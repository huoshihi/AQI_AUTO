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
        private const double DefaultKrigingRangeKm = 65.0;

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
        /// 球面變異函數模型 (Spherical Semivariogram)
        /// </summary>
        private static double SphericalVariogram(double distKm, double nugget, double partialSill, double rangeKm)
        {
            if (distKm <= 1e-6) return 0.0;
            if (distKm >= rangeKm) return nugget + partialSill;
            double ratio = distKm / rangeKm;
            return nugget + partialSill * (1.5 * ratio - 0.5 * ratio * ratio * ratio);
        }

        private static double ComputeStationAqiVariance(IList<StationAirQuality> stations)
        {
            if (stations == null || stations.Count < 2) return 200.0;
            double mean = stations.Average(s => s.Aqi);
            double sumSq = stations.Sum(s => (s.Aqi - mean) * (s.Aqi - mean));
            double variance = sumSq / (stations.Count - 1);
            return Math.Max(25.0, variance);
        }

        /// <summary>
        /// 高斯消去法（含部分主元選取）求解線性聯立方程組 Ax = b。
        /// </summary>
        private static double[] SolveLinearSystem(double[,] matrix, double[] rhs)
        {
            int n = rhs.Length;
            double[,] a = new double[n, n + 1];
            for (int i = 0; i < n; i++)
            {
                for (int j = 0; j < n; j++) a[i, j] = matrix[i, j];
                a[i, n] = rhs[i];
            }

            for (int col = 0; col < n; col++)
            {
                int pivotRow = col;
                double maxVal = Math.Abs(a[col, col]);
                for (int row = col + 1; row < n; row++)
                {
                    double v = Math.Abs(a[row, col]);
                    if (v > maxVal)
                    {
                        maxVal = v;
                        pivotRow = row;
                    }
                }

                if (maxVal < 1e-12) return null;

                if (pivotRow != col)
                {
                    for (int j = col; j <= n; j++)
                    {
                        double tmp = a[col, j];
                        a[col, j] = a[pivotRow, j];
                        a[pivotRow, j] = tmp;
                    }
                }

                double pivot = a[col, col];
                for (int row = col + 1; row < n; row++)
                {
                    double factor = a[row, col] / pivot;
                    if (Math.Abs(factor) < 1e-15) continue;
                    for (int j = col; j <= n; j++)
                    {
                        a[row, j] -= factor * a[col, j];
                    }
                }
            }

            double[] x = new double[n];
            for (int i = n - 1; i >= 0; i--)
            {
                double sum = a[i, n];
                for (int j = i + 1; j < n; j++) sum -= a[i, j] * x[j];
                x[i] = sum / a[i, i];
            }
            return x;
        }

        private static bool TryComputeKrigingWeights(
            double lat,
            double lng,
            List<StationDistanceItem> neighbors,
            double totalSill,
            out double[] weights,
            out double stdError)
        {
            int m = neighbors.Count;
            weights = null;
            stdError = 0.0;
            if (m < 2) return false;

            double nugget = totalSill * 0.15;
            double partialSill = totalSill * 0.85;
            double rangeKm = DefaultKrigingRangeKm;

            int dim = m + 1;
            double[,] mat = new double[dim, dim];
            double[] rhs = new double[dim];

            for (int i = 0; i < m; i++)
            {
                for (int j = 0; j < m; j++)
                {
                    if (i == j)
                    {
                        mat[i, j] = 0.0;
                    }
                    else
                    {
                        double hij = HaversineDistanceKm(
                            neighbors[i].Station.Latitude, neighbors[i].Station.Longitude,
                            neighbors[j].Station.Latitude, neighbors[j].Station.Longitude);
                        mat[i, j] = SphericalVariogram(hij, nugget, partialSill, rangeKm);
                    }
                }
                mat[i, m] = 1.0;
                mat[m, i] = 1.0;
                rhs[i] = SphericalVariogram(neighbors[i].DistanceKm, nugget, partialSill, rangeKm);
            }

            mat[m, m] = 0.0;
            rhs[m] = 1.0;

            double[] sol = SolveLinearSystem(mat, rhs);
            if (sol == null) return false;

            weights = new double[m];
            double krigingVariance = sol[m];
            for (int i = 0; i < m; i++)
            {
                weights[i] = sol[i];
                krigingVariance += sol[i] * rhs[i];
            }

            stdError = Math.Sqrt(Math.Max(0.0, krigingVariance));
            return true;
        }

        /// <summary>
        /// 支援三種推估模式：
        /// "wind_idw"（風場加權 IDW）、"idw"（標準反距離權重）、"kriging"（普通克利金法）
        /// </summary>
        public static AirQualityEstimateResult Estimate(
            double lat,
            double lng,
            IList<StationAirQuality> stations,
            string mode = "wind_idw",
            int k = 4,
            double power = 2.0,
            string locationName = null,
            bool allowDirectSnap = true,
            string persona = "general",
            double? precomputedVariance = null)
        {
            if (stations == null || stations.Count == 0)
            {
                throw new InvalidOperationException("目前無可用測站資料，無法進行空間推估。");
            }

            string normalizedMode = NormalizeMode(mode);
            int minK = normalizedMode == "kriging" ? 3 : 1;
            int clampedK = Math.Max(minK, Math.Min(k, Math.Min(8, stations.Count)));

            var nearest = stations
                .Select(s => new StationDistanceItem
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
            double? krigingStdError = null;

            bool usedKriging = false;
            if (normalizedMode == "kriging" && !isDirect && nearest.Count >= 2)
            {
                double sill = precomputedVariance.HasValue ? precomputedVariance.Value : ComputeStationAqiVariance(stations);
                double[] kWeights;
                double kStdErr;
                if (TryComputeKrigingWeights(lat, lng, nearest, sill, out kWeights, out kStdErr))
                {
                    usedKriging = true;
                    krigingStdError = Math.Round(kStdErr, 1);
                    for (int i = 0; i < nearest.Count; i++)
                    {
                        weightedItems.Add(new WeightedStationItem
                        {
                            Station = nearest[i].Station,
                            DistanceKm = nearest[i].DistanceKm,
                            WindFactor = 1.0,
                            IsUpwind = false,
                            RawWeight = kWeights[i]
                        });
                    }
                    totalWeight = 1.0;
                }
            }

            if (!usedKriging)
            {
                if (normalizedMode == "kriging" && isDirect)
                {
                    krigingStdError = 0.0;
                }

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
                        double transportDir = (item.Station.WindDirection.Value + 180.0) % 360.0;
                        double bearingToTarget = CalculateBearingDegrees(
                            item.Station.Latitude, item.Station.Longitude, lat, lng);
                        double angleDiffRad = ToRadians(bearingToTarget - transportDir);
                        double cosAlignment = Math.Cos(angleDiffRad);
                        double speedScale = Math.Min(item.Station.WindSpeed.Value / 5.0, 1.0);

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
            else if (usedKriging)
            {
                estimatedAqi = Math.Max(0.0, weightedItems.Sum(x => x.Station.Aqi * x.RawWeight));
                pm25 = EstimatePollutantKriging(weightedItems, s => s.Pm25);
                pm10 = EstimatePollutantKriging(weightedItems, s => s.Pm10);
                o3 = EstimatePollutantKriging(weightedItems, s => s.O3);
                no2 = EstimatePollutantKriging(weightedItems, s => s.No2);
                so2 = EstimatePollutantKriging(weightedItems, s => s.So2);
                co = EstimatePollutantKriging(weightedItems, s => s.Co);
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

            double roundedAqi = Math.Round(Math.Max(0.0, estimatedAqi), 1);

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

            if (krigingStdError.HasValue && !isDirect)
            {
                confidenceNote += string.Format(" 克利金估計標準誤約 ±{0:F1} AQI。", krigingStdError.Value);
            }

            double absWeightSum = weightedItems.Sum(x => Math.Abs(x.RawWeight));
            var contributions = new List<StationContribution>();
            for (int i = 0; i < weightedItems.Count; i++)
            {
                var w = weightedItems[i];
                double pct;
                if (isDirect)
                {
                    pct = i == 0 ? 100.0 : 0.0;
                }
                else if (usedKriging)
                {
                    pct = absWeightSum > 0 ? Math.Round((Math.Abs(w.RawWeight) / absWeightSum) * 100.0, 1) : 0.0;
                }
                else
                {
                    pct = Math.Round((w.RawWeight / totalWeight) * 100.0, 1);
                }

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

            string methodLabel = normalizedMode == "kriging"
                ? "普通克利金法（Kriging）"
                : (normalizedMode == "idw" ? "標準 IDW（反距離權重）" : "風場加權 IDW");

            return new AirQualityEstimateResult
            {
                Latitude = Math.Round(lat, 6),
                Longitude = Math.Round(lng, 6),
                LocationName = resolvedName,
                Method = normalizedMode,
                MethodLabel = methodLabel,
                IsDirectStation = isDirect,
                DirectStationName = isDirect ? closest.Station.SiteName : null,
                NearestDistanceKm = Math.Round(closest.DistanceKm, 2),
                ConfidenceLevel = confidenceLevel,
                ConfidenceNote = confidenceNote,
                Aqi = roundedAqi,
                Status = AqiHelper.GetStatus(roundedAqi),
                Color = AqiHelper.GetColor(roundedAqi),
                HealthAdvice = AqiHelper.GetPersonalizedAdvice(roundedAqi, pm25, o3, persona),
                Pm25 = RoundNullable(pm25, 1),
                Pm10 = RoundNullable(pm10, 1),
                O3 = RoundNullable(o3, 1),
                No2 = RoundNullable(no2, 1),
                So2 = RoundNullable(so2, 1),
                Co = RoundNullable(co, 2),
                KrigingStdError = krigingStdError,
                PublishTime = closest.Station.PublishTime,
                ReferenceStations = contributions
            };
        }

        /// <summary>
        /// 沿著起點 A 至終點 B 的採樣座標批次推估沿途空品剖面、PM2.5 吸入暴露量與個人敏感族群建議。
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

            string normalizedMode = NormalizeMode(request.Mode);
            int k = request.K > 0 ? request.K : 4;
            string persona = string.IsNullOrWhiteSpace(request.Persona) ? "general" : request.Persona.Trim().ToLowerInvariant();
            string travelMode = string.IsNullOrWhiteSpace(request.TravelMode) ? "DRIVING" : request.TravelMode.Trim().ToUpperInvariant();
            double stationVariance = ComputeStationAqiVariance(stations);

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

                var est = Estimate(pt.Latitude, pt.Longitude, stations, normalizedMode, k, 2.0, null, true, persona, stationVariance);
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
            double? maxO3 = samples.Any(s => s.O3.HasValue)
                ? (double?)Math.Round(samples.Where(s => s.O3.HasValue).Max(s => s.O3.Value), 1)
                : null;

            double roundedAvgAqi = Math.Round(avgAqi, 1);
            double totalDist = request.TotalDistanceKm > 0.0
                ? Math.Round(request.TotalDistanceKm, 2)
                : samples[samples.Count - 1].DistanceKm;

            // PM2.5 吸入暴露量估算 (μg) = avgPM2.5 (μg/m3) * cabinFactor * ventilation(m3/hr) * duration(hr)
            double? doseUg = null;
            string riskLevel = "低暴露";
            if (avgPm25.HasValue)
            {
                double durationHours = request.DurationMinutes > 0
                    ? request.DurationMinutes / 60.0
                    : EstimateFallbackHours(totalDist, travelMode);
                double effectiveIntakeRate = GetEffectiveIntakeRateM3PerHr(travelMode);
                double rawDose = avgPm25.Value * effectiveIntakeRate * durationHours;
                doseUg = Math.Round(rawDose, 1);

                if (doseUg.Value < 10.0) riskLevel = "低暴露";
                else if (doseUg.Value < 25.0) riskLevel = "中度暴露";
                else if (doseUg.Value < 50.0) riskLevel = "高暴露";
                else riskLevel = "極高暴露";
            }

            string baseAdvice = AqiHelper.GetPersonalizedAdvice(maxSample.Aqi, avgPm25, maxO3, persona);
            string exposureSummary = doseUg.HasValue
                ? string.Format(" 預估整趟 PM2.5 吸入暴露量約 {0:F1} μg（{1}），高峰出現在約 {2:F1} km 處（AQI {3:F0}）。", doseUg.Value, riskLevel, maxSample.DistanceKm, maxSample.Aqi)
                : string.Format(" 高峰出現在約 {0:F1} km 處（AQI {1:F0}）。", maxSample.DistanceKm, maxSample.Aqi);

            string publishTime = stations
                .Select(s => s.PublishTime)
                .Where(t => !string.IsNullOrWhiteSpace(t))
                .FirstOrDefault() ?? string.Empty;

            string methodLabel = normalizedMode == "kriging"
                ? "普通克利金法（Kriging）"
                : (normalizedMode == "idw" ? "標準 IDW（反距離權重）" : "風場加權 IDW");

            return new RouteEstimateResult
            {
                OriginName = string.IsNullOrWhiteSpace(request.OriginName) ? "起點 A" : request.OriginName.Trim(),
                DestinationName = string.IsNullOrWhiteSpace(request.DestinationName) ? "終點 B" : request.DestinationName.Trim(),
                Method = normalizedMode,
                MethodLabel = methodLabel,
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
                MaxO3 = maxO3,
                EstimatedPm25DoseUg = doseUg,
                ExposureRiskLevel = riskLevel,
                Persona = persona,
                OverallStatus = AqiHelper.GetStatus(roundedAvgAqi),
                OverallColor = AqiHelper.GetColor(roundedAvgAqi),
                ExposureAdvice = baseAdvice + exposureSummary,
                PublishTime = publishTime,
                Samples = samples
            };
        }

        /// <summary>
        /// 三方留一法交叉驗證（LOOCV）：標準 IDW vs 風場加權 IDW vs 普通克利金法（Kriging）。
        /// </summary>
        public static ModelComparisonMetrics RunLeaveOneOutValidation(
            IList<StationAirQuality> stations,
            int k = 4,
            double power = 2.0)
        {
            if (stations == null || stations.Count < 4)
            {
                return new ModelComparisonMetrics();
            }

            double fullVariance = ComputeStationAqiVariance(stations);
            double idwAbsSum = 0.0, idwSqSum = 0.0;
            double windAbsSum = 0.0, windSqSum = 0.0;
            double krigAbsSum = 0.0, krigSqSum = 0.0;
            int count = 0;

            for (int i = 0; i < stations.Count; i++)
            {
                var target = stations[i];
                var others = new List<StationAirQuality>(stations.Count - 1);
                for (int j = 0; j < stations.Count; j++)
                {
                    if (j != i) others.Add(stations[j]);
                }

                var idwPred = Estimate(target.Latitude, target.Longitude, others, "idw", k, power, null, false, "general", fullVariance);
                var windPred = Estimate(target.Latitude, target.Longitude, others, "wind_idw", k, power, null, false, "general", fullVariance);
                var krigPred = Estimate(target.Latitude, target.Longitude, others, "kriging", Math.Max(k, 6), power, null, false, "general", fullVariance);

                double idwErr = Math.Abs(idwPred.Aqi - target.Aqi);
                double windErr = Math.Abs(windPred.Aqi - target.Aqi);
                double krigErr = Math.Abs(krigPred.Aqi - target.Aqi);

                idwAbsSum += idwErr; idwSqSum += idwErr * idwErr;
                windAbsSum += windErr; windSqSum += windErr * windErr;
                krigAbsSum += krigErr; krigSqSum += krigErr * krigErr;
                count++;
            }

            double idwMae = Math.Round(idwAbsSum / count, 2);
            double idwRmse = Math.Round(Math.Sqrt(idwSqSum / count), 2);
            double windMae = Math.Round(windAbsSum / count, 2);
            double windRmse = Math.Round(Math.Sqrt(windSqSum / count), 2);
            double krigMae = Math.Round(krigAbsSum / count, 2);
            double krigRmse = Math.Round(Math.Sqrt(krigSqSum / count), 2);

            string better = "wind_idw";
            double bestMae = windMae;
            if (idwMae < bestMae) { better = "idw"; bestMae = idwMae; }
            if (krigMae < bestMae) { better = "kriging"; }

            return new ModelComparisonMetrics
            {
                EvaluatedStations = count,
                IdwMae = idwMae,
                IdwRmse = idwRmse,
                WindIdwMae = windMae,
                WindIdwRmse = windRmse,
                KrigingMae = krigMae,
                KrigingRmse = krigRmse,
                BetterMethod = better
            };
        }

        private static string NormalizeMode(string mode)
        {
            if (string.Equals(mode, "idw", StringComparison.OrdinalIgnoreCase)) return "idw";
            if (string.Equals(mode, "kriging", StringComparison.OrdinalIgnoreCase)) return "kriging";
            return "wind_idw";
        }

        private static double GetEffectiveIntakeRateM3PerHr(string travelMode)
        {
            switch (travelMode)
            {
                case "BICYCLING": return 1.80; // 騎乘換氣量高、全戶外暴露
                case "WALKING": return 1.25;   // 健走換氣量中高、全戶外暴露
                case "STRAIGHT": return 1.20;  // 戶外參考換氣率
                default: return 0.33;          // 開車靜坐 0.60 m3/hr * 車室濾網穿透係數 0.55
            }
        }

        private static double EstimateFallbackHours(double distKm, string travelMode)
        {
            double speedKmh = travelMode == "WALKING" ? 4.5
                : (travelMode == "BICYCLING" ? 15.0 : (travelMode == "STRAIGHT" ? 30.0 : 50.0));
            return Math.Max(0.05, distKm / speedKmh);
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
            return Math.Max(0.0, weightedSum / weightTotal);
        }

        private static double? EstimatePollutantKriging(
            List<WeightedStationItem> items,
            Func<StationAirQuality, double?> selector)
        {
            double weightedSum = 0.0;
            double weightSum = 0.0;
            int validCount = 0;
            foreach (var item in items)
            {
                double? value = selector(item.Station);
                if (value.HasValue)
                {
                    weightedSum += value.Value * item.RawWeight;
                    weightSum += item.RawWeight;
                    validCount++;
                }
            }
            if (validCount == 0 || Math.Abs(weightSum) < 1e-6) return null;
            return Math.Max(0.0, weightedSum / weightSum);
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

        private class StationDistanceItem
        {
            public StationAirQuality Station { get; set; }
            public double DistanceKm { get; set; }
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

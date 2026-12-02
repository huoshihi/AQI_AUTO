/* =========================================================
   AQI_AUTO - Browser-Side Spatial Air Quality Estimator
   Exact JavaScript port of Services/AirQualityEstimator.cs
   - Standard IDW (Inverse Distance Weighting)
   - Wind-Aware IDW (incorporating MOENV wind speed & direction)
   - 6-pollutant estimation + confidence scoring (< 1 ms)
   ========================================================= */
(function (global) {
    "use strict";

    var EARTH_RADIUS_KM = 6371.0;
    var DIRECT_STATION_THRESHOLD_KM = 0.5;

    function toRad(deg) {
        return deg * Math.PI / 180.0;
    }

    function toDeg(rad) {
        return rad * 180.0 / Math.PI;
    }

    function getStatus(aqi) {
        if (aqi <= 50) return "良好";
        if (aqi <= 100) return "普通";
        if (aqi <= 150) return "對敏感族群不健康";
        if (aqi <= 200) return "對所有族群不健康";
        if (aqi <= 300) return "非常不健康";
        return "危害";
    }

    function getColor(aqi) {
        if (aqi <= 50) return "#16a34a";
        if (aqi <= 100) return "#eab308";
        if (aqi <= 150) return "#f97316";
        if (aqi <= 200) return "#dc2626";
        if (aqi <= 300) return "#7e22ce";
        return "#7f1d1d";
    }

    function getHealthAdvice(aqi) {
        if (aqi <= 50) {
            return "空氣品質良好，污染程度低或無污染，適合各類戶外活動與運動。";
        }
        if (aqi <= 100) {
            return "空氣品質普通；極少數極敏感族群建議留意身體狀況，一般民眾可正常戶外活動。";
        }
        if (aqi <= 150) {
            return "對敏感族群（孩童、長者、氣喘或心血管疾病患者）不健康，建議減少長時間劇烈戶外活動並配戴口罩。";
        }
        if (aqi <= 200) {
            return "對所有族群不健康，建議減少戶外活動、外出配戴口罩，室內可開啟空氣清淨機。";
        }
        if (aqi <= 300) {
            return "空氣品質非常不健康，應儘量避免外出並緊閉門窗，敏感族群請留在室內。";
        }
        return "危害等級！全體民眾皆應避免戶外活動，必要外出務必做好完整呼吸防護。";
    }

    function haversineDistanceKm(lat1, lng1, lat2, lng2) {
        var dLat = toRad(lat2 - lat1);
        var dLng = toRad(lng2 - lng1);
        var rLat1 = toRad(lat1);
        var rLat2 = toRad(lat2);
        var a =
            Math.sin(dLat / 2.0) * Math.sin(dLat / 2.0) +
            Math.cos(rLat1) * Math.cos(rLat2) *
            Math.sin(dLng / 2.0) * Math.sin(dLng / 2.0);
        return EARTH_RADIUS_KM * 2.0 * Math.atan2(Math.sqrt(a), Math.sqrt(1.0 - a));
    }

    function calculateBearingDegrees(lat1, lng1, lat2, lng2) {
        var rLat1 = toRad(lat1);
        var rLat2 = toRad(lat2);
        var dLng = toRad(lng2 - lng1);
        var y = Math.sin(dLng) * Math.cos(rLat2);
        var x =
            Math.cos(rLat1) * Math.sin(rLat2) -
            Math.sin(rLat1) * Math.cos(rLat2) * Math.cos(dLng);
        return (toDeg(Math.atan2(y, x)) + 360.0) % 360.0;
    }

    function roundTo(val, digits) {
        if (val === null || val === undefined || isNaN(val)) return null;
        var factor = Math.pow(10, digits);
        return Math.round(val * factor) / factor;
    }

    function estimatePollutant(items, propName) {
        var weightedSum = 0;
        var weightTotal = 0;
        for (var i = 0; i < items.length; i++) {
            var val = items[i].station[propName];
            if (val !== null && val !== undefined && !isNaN(val)) {
                weightedSum += val * items[i].rawWeight;
                weightTotal += items[i].rawWeight;
            }
        }
        return weightTotal > 0 ? weightedSum / weightTotal : null;
    }

    function estimate(lat, lng, stations, mode, k, locationName) {
        if (!stations || stations.length === 0) {
            return { error: "目前無可用測站資料，無法進行空間推估。" };
        }

        var normalizedMode = mode === "idw" ? "idw" : "wind_idw";
        var clampedK = Math.max(1, Math.min(k || 4, Math.min(8, stations.length)));
        var power = 2.0;

        var scored = stations.map(function (st) {
            return {
                station: st,
                distanceKm: haversineDistanceKm(lat, lng, st.latitude, st.longitude)
            };
        });
        scored.sort(function (a, b) { return a.distanceKm - b.distanceKm; });

        var nearest = scored.slice(0, clampedK);
        var closest = nearest[0];
        var isDirect = closest.distanceKm <= DIRECT_STATION_THRESHOLD_KM;

        var weightedItems = [];
        var totalWeight = 0;

        for (var i = 0; i < nearest.length; i++) {
            var item = nearest[i];
            var st = item.station;
            var safeDist = Math.max(item.distanceKm, 0.05);
            var baseWeight = 1.0 / Math.pow(safeDist, power);
            var windFactor = 1.0;
            var isUpwind = false;

            if (
                normalizedMode === "wind_idw" &&
                st.windSpeed !== null && st.windSpeed !== undefined &&
                st.windDirection !== null && st.windDirection !== undefined &&
                st.windSpeed > 0.1
            ) {
                var transportDir = (st.windDirection + 180.0) % 360.0;
                var bearingToTarget = calculateBearingDegrees(st.latitude, st.longitude, lat, lng);
                var cosAlign = Math.cos(toRad(bearingToTarget - transportDir));
                var speedScale = Math.min(st.windSpeed / 5.0, 1.0);
                windFactor = 1.0 + 0.45 * speedScale * cosAlign;
                isUpwind = cosAlign > 0.25;
            }

            var finalWeight = baseWeight * windFactor;
            totalWeight += finalWeight;
            weightedItems.push({
                station: st,
                distanceKm: item.distanceKm,
                windFactor: windFactor,
                isUpwind: isUpwind,
                rawWeight: finalWeight
            });
        }

        var estimatedAqi, pm25, pm10, o3, no2, so2, co;
        if (isDirect) {
            var direct = closest.station;
            estimatedAqi = direct.aqi;
            pm25 = direct.pm25;
            pm10 = direct.pm10;
            o3 = direct.o3;
            no2 = direct.no2;
            so2 = direct.so2;
            co = direct.co;
        } else {
            var aqiSum = 0;
            for (var j = 0; j < weightedItems.length; j++) {
                aqiSum += weightedItems[j].station.aqi * weightedItems[j].rawWeight;
            }
            estimatedAqi = aqiSum / totalWeight;
            pm25 = estimatePollutant(weightedItems, "pm25");
            pm10 = estimatePollutant(weightedItems, "pm10");
            o3 = estimatePollutant(weightedItems, "o3");
            no2 = estimatePollutant(weightedItems, "no2");
            so2 = estimatePollutant(weightedItems, "so2");
            co = estimatePollutant(weightedItems, "co");
        }

        var roundedAqi = roundTo(estimatedAqi, 1);

        var confidenceLevel, confidenceNote;
        if (isDirect) {
            confidenceLevel = "實測";
            confidenceNote = "距離 " + closest.station.siteName + " 測站僅 " + closest.distanceKm.toFixed(2) + " 公里，直接採用該站即時監測值。";
        } else if (closest.distanceKm <= 5.0) {
            confidenceLevel = "高";
            confidenceNote = "最近測站（" + closest.station.siteName + "）距離 " + closest.distanceKm.toFixed(1) + " 公里（5 公里內），空間推估可靠度高。";
        } else if (closest.distanceKm <= 15.0) {
            confidenceLevel = "中";
            confidenceNote = "最近測站（" + closest.station.siteName + "）距離 " + closest.distanceKm.toFixed(1) + " 公里，屬合理區域內插範圍。";
        } else {
            confidenceLevel = "低";
            confidenceNote = "最近測站（" + closest.station.siteName + "）距離 " + closest.distanceKm.toFixed(1) + " 公里（超過 15 公里，可能位於山區、偏鄉或海面），數值僅供趨勢參考。";
        }

        var contributions = weightedItems.map(function (w, idx) {
            var pct = isDirect
                ? (idx === 0 ? 100.0 : 0.0)
                : roundTo((w.rawWeight / totalWeight) * 100.0, 1);

            return {
                siteName: w.station.siteName,
                county: w.station.county,
                latitude: w.station.latitude,
                longitude: w.station.longitude,
                distanceKm: roundTo(w.distanceKm, 2),
                aqi: w.station.aqi,
                pm25: w.station.pm25,
                windSpeed: w.station.windSpeed,
                windDirection: w.station.windDirection,
                windDirectionText: w.station.windDirectionText || "無資料",
                windFactor: roundTo(w.windFactor, 2),
                weightPercent: pct,
                isUpwind: w.isUpwind
            };
        });

        var resolvedName = locationName && locationName.trim()
            ? locationName.trim()
            : (isDirect
                ? closest.station.county + " " + closest.station.siteName + "測站"
                : "自訂推估點（鄰近 " + closest.station.county + closest.station.siteName + "）");

        return {
            latitude: roundTo(lat, 6),
            longitude: roundTo(lng, 6),
            locationName: resolvedName,
            method: normalizedMode,
            methodLabel: normalizedMode === "wind_idw" ? "風場加權 IDW" : "標準 IDW（反距離權重）",
            isDirectStation: isDirect,
            directStationName: isDirect ? closest.station.siteName : null,
            nearestDistanceKm: roundTo(closest.distanceKm, 2),
            confidenceLevel: confidenceLevel,
            confidenceNote: confidenceNote,
            aqi: roundedAqi,
            status: getStatus(roundedAqi),
            color: getColor(roundedAqi),
            healthAdvice: getHealthAdvice(roundedAqi),
            pm25: roundTo(pm25, 1),
            pm10: roundTo(pm10, 1),
            o3: roundTo(o3, 1),
            no2: roundTo(no2, 1),
            so2: roundTo(so2, 1),
            co: roundTo(co, 2),
            publishTime: closest.station.publishTime,
            referenceStations: contributions
        };
    }

    global.AqiEstimator = {
        estimate: estimate,
        getStatus: getStatus,
        getColor: getColor,
        getHealthAdvice: getHealthAdvice,
        haversineDistanceKm: haversineDistanceKm
    };
})(window);

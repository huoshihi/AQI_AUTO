/* =========================================================
   AQI_AUTO - Browser-Side Spatial Air Quality Estimator
   Exact JavaScript port of Services/AirQualityEstimator.cs
   - Wind-Aware IDW, Standard IDW, and Ordinary Kriging (+ std error)
   - Personalized Sensitive-Group Health Advice (with O3 alerts)
   - Route PM2.5 Inhaled Exposure Dose (μg) by Travel Mode & Duration
   ========================================================= */
(function (global) {
    "use strict";

    var EARTH_RADIUS_KM = 6371.0;
    var DIRECT_STATION_THRESHOLD_KM = 0.5;
    var DEFAULT_KRIGING_RANGE_KM = 65.0;

    function toRad(deg) { return deg * Math.PI / 180.0; }
    function toDeg(rad) { return rad * 180.0 / Math.PI; }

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

    function getPm25Color(pm25) {
        if (pm25 <= 15.4) return "#16a34a";
        if (pm25 <= 35.4) return "#eab308";
        if (pm25 <= 54.4) return "#f97316";
        if (pm25 <= 150.4) return "#dc2626";
        if (pm25 <= 250.4) return "#7e22ce";
        return "#7f1d1d";
    }

    function getHealthAdvice(aqi) {
        if (aqi <= 50) return "空氣品質良好，污染程度低或無污染，適合各類戶外活動與運動。";
        if (aqi <= 100) return "空氣品質普通；極少數極敏感族群建議留意身體狀況，一般民眾可正常戶外活動。";
        if (aqi <= 150) return "對敏感族群（孩童、長者、氣喘或心血管疾病患者）不健康，建議減少長時間劇烈戶外活動並配戴口罩。";
        if (aqi <= 200) return "對所有族群不健康，建議減少戶外活動、外出配戴口罩，室內可開啟空氣清淨機。";
        if (aqi <= 300) return "空氣品質非常不健康，應儘量避免外出並緊閉門窗，敏感族群請留在室內。";
        return "危害等級！全體民眾皆應避免戶外活動，必要外出務必做好完整呼吸防護。";
    }

    function getPersonalizedAdvice(aqi, pm25, o3, persona) {
        var p = (persona || "general").toLowerCase();
        var o3Note = (o3 !== null && o3 !== undefined && o3 >= 70)
            ? ("（注意：目前臭氧 O₃ 偏高達 " + Math.round(o3) + " ppb，午後陽光強時容易刺激呼吸道。）")
            : "";

        if (p === "sensitive") {
            if (aqi <= 50) return "空氣良好，過敏／氣喘族群可正常外出，仍建議隨身備妥常用藥物。" + o3Note;
            if (aqi <= 100) return "普通等級；過敏或氣喘族群外出建議配戴醫療口罩，避免長時間停留於車流密集路段。" + o3Note;
            if (aqi <= 150) return "對敏感族群不健康！強烈建議減少外出、務必配戴貼合度佳的口罩，室內開啟空氣清淨機。" + o3Note;
            return "高風險警戒！過敏／氣喘族群請留於室內緊閉門窗，必要外出請配戴 N95 等級口罩。" + o3Note;
        }
        if (p === "elderly_child") {
            if (aqi <= 50) return "空氣品質良好，適合長者散步與孩童戶外遊戲。" + o3Note;
            if (aqi <= 85) return "空氣品質尚可，長者與孩童可進行溫和戶外活動，留意體力與呼吸狀況。" + o3Note;
            if (aqi <= 150) return "空氣品質偏弱，建議縮短長者與孩童戶外停留時間並配戴口罩。" + o3Note;
            return "空氣品質不良，長者與孩童應避免戶外活動並留在室內清淨空間。" + o3Note;
        }
        if (p === "athlete") {
            if (aqi <= 50 && (o3 === null || o3 === undefined || o3 < 70)) {
                return "極佳運動條件！適合戶外慢跑、騎行與高強度間歇訓練。";
            }
            if (aqi <= 100 && (o3 === null || o3 === undefined || o3 < 85)) {
                return "可進行中低強度戶外運動；高強度訓練因換氣量高，建議避開尖峰車潮並縮短時間。" + o3Note;
            }
            return "不建議進行劇烈戶外運動！運動時 PM2.5 吸入量可增為靜息的 3 倍以上，建議改為室內訓練。" + o3Note;
        }
        return getHealthAdvice(aqi) + o3Note;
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

    function sphericalVariogram(distKm, nugget, partialSill, rangeKm) {
        if (distKm <= 1e-6) return 0.0;
        if (distKm >= rangeKm) return nugget + partialSill;
        var r = distKm / rangeKm;
        return nugget + partialSill * (1.5 * r - 0.5 * r * r * r);
    }

    function computeStationVariance(stations) {
        if (!stations || stations.length < 2) return 200.0;
        var sum = 0;
        for (var i = 0; i < stations.length; i++) sum += stations[i].aqi;
        var mean = sum / stations.length;
        var sq = 0;
        for (var j = 0; j < stations.length; j++) {
            var d = stations[j].aqi - mean;
            sq += d * d;
        }
        return Math.max(25.0, sq / (stations.length - 1));
    }

    function solveLinearSystem(mat, rhs) {
        var n = rhs.length;
        var a = new Array(n);
        for (var i = 0; i < n; i++) {
            a[i] = mat[i].slice();
            a[i].push(rhs[i]);
        }

        for (var col = 0; col < n; col++) {
            var pivotRow = col;
            var maxVal = Math.abs(a[col][col]);
            for (var row = col + 1; row < n; row++) {
                var v = Math.abs(a[row][col]);
                if (v > maxVal) { maxVal = v; pivotRow = row; }
            }
            if (maxVal < 1e-12) return null;
            if (pivotRow !== col) {
                var tmp = a[col]; a[col] = a[pivotRow]; a[pivotRow] = tmp;
            }
            var pivot = a[col][col];
            for (var r2 = col + 1; r2 < n; r2++) {
                var factor = a[r2][col] / pivot;
                if (Math.abs(factor) < 1e-15) continue;
                for (var j = col; j <= n; j++) a[r2][j] -= factor * a[col][j];
            }
        }

        var x = new Array(n);
        for (var k = n - 1; k >= 0; k--) {
            var s = a[k][n];
            for (var c = k + 1; c < n; c++) s -= a[k][c] * x[c];
            x[k] = s / a[k][k];
        }
        return x;
    }

    function computeKrigingWeights(neighbors, totalSill) {
        var m = neighbors.length;
        if (m < 2) return null;
        var nugget = totalSill * 0.15;
        var partialSill = totalSill * 0.85;
        var dim = m + 1;
        var mat = [];
        var rhs = new Array(dim);

        for (var i = 0; i < dim; i++) {
            mat.push(new Array(dim).fill(0.0));
        }

        for (var r = 0; r < m; r++) {
            var sr = neighbors[r].station;
            for (var c = 0; c < m; c++) {
                if (r !== c) {
                    var sc = neighbors[c].station;
                    var hij = haversineDistanceKm(sr.latitude, sr.longitude, sc.latitude, sc.longitude);
                    mat[r][c] = sphericalVariogram(hij, nugget, partialSill, DEFAULT_KRIGING_RANGE_KM);
                }
            }
            mat[r][m] = 1.0;
            mat[m][r] = 1.0;
            rhs[r] = sphericalVariogram(neighbors[r].distanceKm, nugget, partialSill, DEFAULT_KRIGING_RANGE_KM);
        }
        rhs[m] = 1.0;

        var sol = solveLinearSystem(mat, rhs);
        if (!sol) return null;

        var weights = sol.slice(0, m);
        var variance = sol[m];
        for (var w = 0; w < m; w++) variance += weights[w] * rhs[w];

        return {
            weights: weights,
            stdError: Math.sqrt(Math.max(0.0, variance))
        };
    }

    function estimatePollutant(items, propName, isKriging) {
        var weightedSum = 0;
        var weightTotal = 0;
        var validCount = 0;
        for (var i = 0; i < items.length; i++) {
            var val = items[i].station[propName];
            if (val !== null && val !== undefined && !isNaN(val)) {
                weightedSum += val * items[i].rawWeight;
                weightTotal += items[i].rawWeight;
                validCount++;
            }
        }
        if (validCount === 0) return null;
        if (isKriging) {
            if (Math.abs(weightTotal) < 1e-6) return null;
            return Math.max(0.0, weightedSum / weightTotal);
        }
        return weightTotal > 0 ? Math.max(0.0, weightedSum / weightTotal) : null;
    }

    function normalizeMode(mode) {
        if (mode === "idw") return "idw";
        if (mode === "kriging") return "kriging";
        return "wind_idw";
    }

    function estimate(lat, lng, stations, mode, k, locationName, persona, precomputedVariance) {
        if (!stations || stations.length === 0) {
            return { error: "目前無可用測站資料，無法進行空間推估。" };
        }

        var normalizedMode = normalizeMode(mode);
        var minK = normalizedMode === "kriging" ? 3 : 1;
        var clampedK = Math.max(minK, Math.min(k || 4, Math.min(8, stations.length)));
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
        var krigingStdError = null;
        var usedKriging = false;

        if (normalizedMode === "kriging" && !isDirect && nearest.length >= 2) {
            var sill = precomputedVariance !== undefined && precomputedVariance !== null
                ? precomputedVariance
                : computeStationVariance(stations);
            var krig = computeKrigingWeights(nearest, sill);
            if (krig) {
                usedKriging = true;
                krigingStdError = roundTo(krig.stdError, 1);
                for (var ki = 0; ki < nearest.length; ki++) {
                    weightedItems.push({
                        station: nearest[ki].station,
                        distanceKm: nearest[ki].distanceKm,
                        windFactor: 1.0,
                        isUpwind: false,
                        rawWeight: krig.weights[ki]
                    });
                }
                totalWeight = 1.0;
            }
        }

        if (!usedKriging) {
            if (normalizedMode === "kriging" && isDirect) krigingStdError = 0.0;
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
        }

        var estimatedAqi, pm25, pm10, o3, no2, so2, co;
        if (isDirect) {
            var direct = closest.station;
            estimatedAqi = direct.aqi;
            pm25 = direct.pm25; pm10 = direct.pm10; o3 = direct.o3;
            no2 = direct.no2; so2 = direct.so2; co = direct.co;
        } else if (usedKriging) {
            var kAqiSum = 0;
            for (var kj = 0; kj < weightedItems.length; kj++) {
                kAqiSum += weightedItems[kj].station.aqi * weightedItems[kj].rawWeight;
            }
            estimatedAqi = Math.max(0.0, kAqiSum);
            pm25 = estimatePollutant(weightedItems, "pm25", true);
            pm10 = estimatePollutant(weightedItems, "pm10", true);
            o3 = estimatePollutant(weightedItems, "o3", true);
            no2 = estimatePollutant(weightedItems, "no2", true);
            so2 = estimatePollutant(weightedItems, "so2", true);
            co = estimatePollutant(weightedItems, "co", true);
        } else {
            var aqiSum = 0;
            for (var j = 0; j < weightedItems.length; j++) {
                aqiSum += weightedItems[j].station.aqi * weightedItems[j].rawWeight;
            }
            estimatedAqi = aqiSum / totalWeight;
            pm25 = estimatePollutant(weightedItems, "pm25", false);
            pm10 = estimatePollutant(weightedItems, "pm10", false);
            o3 = estimatePollutant(weightedItems, "o3", false);
            no2 = estimatePollutant(weightedItems, "no2", false);
            so2 = estimatePollutant(weightedItems, "so2", false);
            co = estimatePollutant(weightedItems, "co", false);
        }

        var roundedAqi = roundTo(Math.max(0.0, estimatedAqi), 1);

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

        if (krigingStdError !== null && !isDirect) {
            confidenceNote += " 克利金估計標準誤約 ±" + krigingStdError.toFixed(1) + " AQI。";
        }

        var absWeightSum = 0;
        for (var aw = 0; aw < weightedItems.length; aw++) absWeightSum += Math.abs(weightedItems[aw].rawWeight);

        var contributions = weightedItems.map(function (w, idx) {
            var pct;
            if (isDirect) pct = idx === 0 ? 100.0 : 0.0;
            else if (usedKriging) pct = absWeightSum > 0 ? roundTo((Math.abs(w.rawWeight) / absWeightSum) * 100.0, 1) : 0.0;
            else pct = roundTo((w.rawWeight / totalWeight) * 100.0, 1);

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

        var methodLabel = normalizedMode === "kriging"
            ? "普通克利金法（Kriging）"
            : (normalizedMode === "idw" ? "標準 IDW（反距離權重）" : "風場加權 IDW");

        return {
            latitude: roundTo(lat, 6),
            longitude: roundTo(lng, 6),
            locationName: resolvedName,
            method: normalizedMode,
            methodLabel: methodLabel,
            isDirectStation: isDirect,
            directStationName: isDirect ? closest.station.siteName : null,
            nearestDistanceKm: roundTo(closest.distanceKm, 2),
            confidenceLevel: confidenceLevel,
            confidenceNote: confidenceNote,
            aqi: roundedAqi,
            status: getStatus(roundedAqi),
            color: getColor(roundedAqi),
            healthAdvice: getPersonalizedAdvice(roundedAqi, pm25, o3, persona),
            pm25: roundTo(pm25, 1),
            pm10: roundTo(pm10, 1),
            o3: roundTo(o3, 1),
            no2: roundTo(no2, 1),
            so2: roundTo(so2, 1),
            co: roundTo(co, 2),
            krigingStdError: krigingStdError,
            publishTime: closest.station.publishTime,
            referenceStations: contributions
        };
    }

    function buildCorridorPath(origin, destination, steps) {
        var count = Math.max(2, steps || 24);
        var pts = [];
        for (var i = 0; i <= count; i++) {
            var t = i / count;
            pts.push({
                lat: origin.lat + (destination.lat - origin.lat) * t,
                lng: origin.lng + (destination.lng - origin.lng) * t
            });
        }
        return pts;
    }

    function samplePathWithSegments(rawPath, targetSamples) {
        if (!rawPath || rawPath.length < 2) {
            return { samples: [], segments: [], totalDistanceKm: 0 };
        }

        var cum = [0];
        var totalDist = 0;
        for (var i = 1; i < rawPath.length; i++) {
            totalDist += haversineDistanceKm(
                rawPath[i - 1].lat, rawPath[i - 1].lng,
                rawPath[i].lat, rawPath[i].lng
            );
            cum.push(totalDist);
        }

        var numSamples = totalDist < 0.2 ? 2 : Math.max(6, Math.min(targetSamples || 32, 48));
        var samplePoints = [];
        var segments = [];
        var segIdx = 0;

        function interpolateAtDistance(targetD) {
            while (segIdx < cum.length - 2 && cum[segIdx + 1] < targetD) segIdx++;
            var d0 = cum[segIdx];
            var d1 = cum[segIdx + 1];
            var span = d1 - d0;
            var frac = span > 1e-9 ? Math.max(0, Math.min(1, (targetD - d0) / span)) : 0;
            return {
                lat: rawPath[segIdx].lat + (rawPath[segIdx + 1].lat - rawPath[segIdx].lat) * frac,
                lng: rawPath[segIdx].lng + (rawPath[segIdx + 1].lng - rawPath[segIdx].lng) * frac,
                rawIndex: segIdx
            };
        }

        for (var s = 0; s < numSamples; s++) {
            var d = numSamples === 1 ? 0 : (totalDist * s) / (numSamples - 1);
            var p = interpolateAtDistance(d);
            samplePoints.push({
                lat: p.lat,
                lng: p.lng,
                distanceFromStartKm: roundTo(d, 2),
                rawIndex: p.rawIndex
            });
        }

        for (var k = 0; k < samplePoints.length - 1; k++) {
            var startPt = samplePoints[k];
            var endPt = samplePoints[k + 1];
            var subPath = [{ lat: startPt.lat, lng: startPt.lng }];
            for (var r = startPt.rawIndex + 1; r <= endPt.rawIndex; r++) {
                if (r < rawPath.length) subPath.push({ lat: rawPath[r].lat, lng: rawPath[r].lng });
            }
            subPath.push({ lat: endPt.lat, lng: endPt.lng });
            segments.push({
                index: k,
                path: subPath,
                midDistanceKm: roundTo((startPt.distanceFromStartKm + endPt.distanceFromStartKm) / 2, 2)
            });
        }

        return {
            samples: samplePoints,
            segments: segments,
            totalDistanceKm: roundTo(totalDist, 2)
        };
    }

    function getEffectiveIntakeRateM3PerHr(travelMode) {
        if (travelMode === "BICYCLING") return 1.80;
        if (travelMode === "WALKING") return 1.25;
        if (travelMode === "STRAIGHT") return 1.20;
        return 0.33; // DRIVING: 0.60 m3/hr * 0.55 cabin filter factor
    }

    function estimateFallbackHours(distKm, travelMode) {
        var speedKmh = travelMode === "WALKING" ? 4.5
            : (travelMode === "BICYCLING" ? 15.0 : (travelMode === "STRAIGHT" ? 30.0 : 50.0));
        return Math.max(0.05, distKm / speedKmh);
    }

    function estimateRoute(routeSpec, stations) {
        if (!routeSpec || !routeSpec.points || routeSpec.points.length < 2) {
            return { error: "路線採樣點不足（至少需要起點與終點）。" };
        }
        if (!stations || stations.length === 0) {
            return { error: "目前無可用測站資料，無法進行路線推估。" };
        }

        var mode = normalizeMode(routeSpec.mode);
        var k = routeSpec.k || 4;
        var persona = (routeSpec.persona || "general").toLowerCase();
        var travelMode = (routeSpec.travelMode || "DRIVING").toUpperCase();
        var stationVariance = computeStationVariance(stations);

        var samples = [];
        var cumDist = 0;

        for (var i = 0; i < routeSpec.points.length; i++) {
            var pt = routeSpec.points[i];
            var distKm = pt.distanceFromStartKm;
            if (i > 0 && (distKm === undefined || distKm === null || distKm <= 0)) {
                var prev = routeSpec.points[i - 1];
                cumDist += haversineDistanceKm(prev.lat, prev.lng, pt.lat, pt.lng);
                distKm = cumDist;
            } else {
                cumDist = distKm || 0;
            }

            var est = estimate(pt.lat, pt.lng, stations, mode, k, null, persona, stationVariance);
            var nearestName = (est.referenceStations && est.referenceStations.length > 0)
                ? est.referenceStations[0].siteName
                : "";

            samples.push({
                index: i,
                latitude: roundTo(pt.lat, 6),
                longitude: roundTo(pt.lng, 6),
                distanceKm: roundTo(distKm, 2),
                aqi: est.aqi,
                pm25: est.pm25,
                pm10: est.pm10,
                o3: est.o3,
                status: est.status,
                color: est.color,
                nearestStationName: nearestName,
                nearestDistanceKm: est.nearestDistanceKm,
                confidenceLevel: est.confidenceLevel
            });
        }

        var wAqiSum = 0, totalSegDist = 0, wPm25Sum = 0, totalPm25Dist = 0;
        for (var j = 0; j < samples.length - 1; j++) {
            var segLen = Math.max(0, samples[j + 1].distanceKm - samples[j].distanceKm);
            if (segLen > 0) {
                wAqiSum += ((samples[j].aqi + samples[j + 1].aqi) * 0.5) * segLen;
                totalSegDist += segLen;
                if (samples[j].pm25 !== null && samples[j + 1].pm25 !== null) {
                    wPm25Sum += ((samples[j].pm25 + samples[j + 1].pm25) * 0.5) * segLen;
                    totalPm25Dist += segLen;
                }
            }
        }

        var avgAqi = totalSegDist > 0
            ? wAqiSum / totalSegDist
            : samples.reduce(function (acc, s) { return acc + s.aqi; }, 0) / samples.length;

        var avgPm25 = null;
        if (totalPm25Dist > 0) {
            avgPm25 = roundTo(wPm25Sum / totalPm25Dist, 1);
        } else {
            var validPm = samples.filter(function (s) { return s.pm25 !== null; });
            if (validPm.length > 0) {
                avgPm25 = roundTo(validPm.reduce(function (acc, s) { return acc + s.pm25; }, 0) / validPm.length, 1);
            }
        }

        var maxSample = samples[0], minSample = samples[0];
        var maxPm25 = null, maxO3 = null;
        for (var m = 0; m < samples.length; m++) {
            if (samples[m].aqi > maxSample.aqi) maxSample = samples[m];
            if (samples[m].aqi < minSample.aqi) minSample = samples[m];
            if (samples[m].pm25 !== null && (maxPm25 === null || samples[m].pm25 > maxPm25)) maxPm25 = samples[m].pm25;
            if (samples[m].o3 !== null && (maxO3 === null || samples[m].o3 > maxO3)) maxO3 = samples[m].o3;
        }

        var roundedAvgAqi = roundTo(avgAqi, 1);
        var totalDist = routeSpec.totalDistanceKm > 0
            ? roundTo(routeSpec.totalDistanceKm, 2)
            : samples[samples.length - 1].distanceKm;

        var doseUg = null;
        var riskLevel = "低暴露";
        if (avgPm25 !== null) {
            var durationHours = (routeSpec.durationMinutes && routeSpec.durationMinutes > 0)
                ? (routeSpec.durationMinutes / 60.0)
                : estimateFallbackHours(totalDist, travelMode);
            var intakeRate = getEffectiveIntakeRateM3PerHr(travelMode);
            doseUg = roundTo(avgPm25 * intakeRate * durationHours, 1);

            if (doseUg < 10) riskLevel = "低暴露";
            else if (doseUg < 25) riskLevel = "中度暴露";
            else if (doseUg < 50) riskLevel = "高暴露";
            else riskLevel = "極高暴露";
        }

        var baseAdvice = getPersonalizedAdvice(maxSample.aqi, avgPm25, maxO3, persona);
        var doseText = doseUg !== null
            ? (" 預估整趟 PM2.5 吸入暴露量約 " + doseUg.toFixed(1) + " μg（" + riskLevel + "），高峰出現在約 " + maxSample.distanceKm.toFixed(1) + " km 處（AQI " + Math.round(maxSample.aqi) + "）。")
            : (" 高峰出現在約 " + maxSample.distanceKm.toFixed(1) + " km 處（AQI " + Math.round(maxSample.aqi) + "）。");

        var methodLabel = mode === "kriging"
            ? "普通克利金法（Kriging）"
            : (mode === "idw" ? "標準 IDW（反距離權重）" : "風場加權 IDW");

        return {
            originName: (routeSpec.originName || "起點 A").trim(),
            destinationName: (routeSpec.destinationName || "終點 B").trim(),
            method: mode,
            methodLabel: methodLabel,
            totalDistanceKm: totalDist,
            durationText: routeSpec.durationText || "",
            summary: routeSpec.summary || "",
            isRoadRoute: !!routeSpec.isRoadRoute,
            sampleCount: samples.length,
            averageAqi: roundedAvgAqi,
            maxAqi: maxSample.aqi,
            minAqi: minSample.aqi,
            maxAqiDistanceKm: maxSample.distanceKm,
            averagePm25: avgPm25,
            maxPm25: maxPm25 !== null ? roundTo(maxPm25, 1) : null,
            maxO3: maxO3 !== null ? roundTo(maxO3, 1) : null,
            estimatedPm25DoseUg: doseUg,
            exposureRiskLevel: riskLevel,
            persona: persona,
            overallStatus: getStatus(roundedAvgAqi),
            overallColor: getColor(roundedAvgAqi),
            exposureAdvice: baseAdvice + doseText,
            publishTime: stations[0].publishTime || "",
            samples: samples
        };
    }

    global.AqiEstimator = {
        estimate: estimate,
        estimateRoute: estimateRoute,
        samplePathWithSegments: samplePathWithSegments,
        buildCorridorPath: buildCorridorPath,
        getStatus: getStatus,
        getColor: getColor,
        getPm25Color: getPm25Color,
        getHealthAdvice: getHealthAdvice,
        getPersonalizedAdvice: getPersonalizedAdvice,
        haversineDistanceKm: haversineDistanceKm
    };
})(window);

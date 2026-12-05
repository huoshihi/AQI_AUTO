/* =========================================================
   AQI_AUTO - GitHub Pages Static App Controller
   Phase 1: Live 84 stations, free Canvas IDW heatmap, click-anywhere estimation
   Phase 2: Origin A -> Destination B route AQI estimation, segmented colors,
            alternative route comparison & interactive profile chart
   ========================================================= */
(function () {
    "use strict";

    var state = {
        map: null,
        geocoder: null,
        directionsService: null,
        infoWindow: null,
        stations: [],
        stationMarkers: [],
        windMarkers: [],
        targetMarker: null,
        connectionLines: [],
        connectionLabels: [],
        canvasOverlay: null,
        mode: "wind_idw",
        k: 4,
        persona: "general",
        showStations: true,
        showHeatmap: true,
        showWind: false,
        showMicro: false,
        microSensors: [],
        microMarkers: [],
        microLoaded: false,
        lastSelectedPoint: null,

        // Phase 2: Route Mode State
        activeTab: "single", // "single" | "route"
        travelMode: "DRIVING", // "DRIVING" | "BICYCLING" | "WALKING" | "STRAIGHT"
        pickingEndpoint: null, // "origin" | "destination" | null
        originPoint: null, // { lat, lng, name }
        destPoint: null,   // { lat, lng, name }
        routeOriginMarker: null,
        routeDestMarker: null,
        routePolylines: [],
        routeHoverMarker: null,
        routeCandidates: [], // [{ rawPath, summary, durationText, totalDistanceKm, isRoadRoute, segments, result }]
        activeRouteIndex: 0,
        profileChart: null,
        chartMetric: "aqi"
    };

    var TAIWAN_CENTER = { lat: 23.82, lng: 120.96 };

    // Built-in free Taiwan major cities & popular landmarks (zero Geocoding quota!)
    var TAIWAN_PLACES = {
        "台北": { lat: 25.0478, lng: 121.5170, name: "臺北市中心" },
        "台北市": { lat: 25.0478, lng: 121.5170, name: "臺北市中心" },
        "台北車站": { lat: 25.0478, lng: 121.5170, name: "臺北車站" },
        "台北101": { lat: 25.0339, lng: 121.5645, name: "臺北 101" },
        "陽明山": { lat: 25.1942, lng: 121.5609, name: "陽明山" },
        "淡水老街": { lat: 25.1704, lng: 121.4404, name: "淡水老街" },
        "九份": { lat: 25.1099, lng: 121.8452, name: "九份老街" },
        "新北": { lat: 25.0123, lng: 121.4657, name: "新北市板橋" },
        "新北市": { lat: 25.0123, lng: 121.4657, name: "新北市板橋" },
        "板橋車站": { lat: 25.0143, lng: 121.4637, name: "板橋車站" },
        "基隆": { lat: 25.1283, lng: 121.7419, name: "基隆市" },
        "桃園": { lat: 24.9936, lng: 121.3010, name: "桃園市" },
        "桃園機場": { lat: 25.0797, lng: 121.2342, name: "桃園國際機場" },
        "新竹": { lat: 24.8017, lng: 120.9716, name: "新竹市" },
        "新竹車站": { lat: 24.8017, lng: 120.9716, name: "新竹車站" },
        "竹科": { lat: 24.7820, lng: 121.0070, name: "新竹科學園區" },
        "苗栗": { lat: 24.5602, lng: 120.8214, name: "苗栗市" },
        "台中": { lat: 24.1373, lng: 120.6869, name: "臺中市" },
        "台中市": { lat: 24.1373, lng: 120.6869, name: "臺中市" },
        "台中車站": { lat: 24.1373, lng: 120.6869, name: "臺中車站" },
        "逢甲": { lat: 24.1788, lng: 120.6467, name: "逢甲夜市" },
        "中科": { lat: 24.2124, lng: 120.6197, name: "中部科學園區" },
        "彰化": { lat: 24.0816, lng: 120.5385, name: "彰化市" },
        "南投": { lat: 23.9097, lng: 120.6847, name: "南投市" },
        "日月潭": { lat: 23.8586, lng: 120.9159, name: "日月潭" },
        "雲林": { lat: 23.7092, lng: 120.4313, name: "雲林縣" },
        "嘉義": { lat: 23.4791, lng: 120.4412, name: "嘉義市" },
        "阿里山": { lat: 23.5105, lng: 120.8027, name: "阿里山" },
        "台南": { lat: 22.9972, lng: 120.2126, name: "臺南市" },
        "台南市": { lat: 22.9972, lng: 120.2126, name: "臺南市" },
        "台南車站": { lat: 22.9972, lng: 120.2126, name: "臺南車站" },
        "南科": { lat: 23.1120, lng: 120.2738, name: "南部科學園區" },
        "高雄": { lat: 22.6396, lng: 120.3021, name: "高雄市" },
        "高雄市": { lat: 22.6396, lng: 120.3021, name: "高雄市" },
        "高雄車站": { lat: 22.6396, lng: 120.3021, name: "高雄車站" },
        "左營高鐵": { lat: 22.6873, lng: 120.3075, name: "高鐵左營站" },
        "屏東": { lat: 22.6690, lng: 120.4862, name: "屏東市" },
        "墾丁": { lat: 21.9449, lng: 120.7987, name: "墾丁" },
        "宜蘭": { lat: 24.7544, lng: 121.7582, name: "宜蘭市" },
        "羅東": { lat: 24.6770, lng: 121.7745, name: "羅東" },
        "花蓮": { lat: 23.9933, lng: 121.6015, name: "花蓮市" },
        "台東": { lat: 22.7583, lng: 121.1444, name: "臺東市" },
        "澎湖": { lat: 23.5712, lng: 119.5793, name: "澎湖馬公" },
        "金門": { lat: 24.4321, lng: 118.3171, name: "金門縣" },
        "馬祖": { lat: 26.1505, lng: 119.9499, name: "連江縣馬祖" }
    };

    function lookupLocalTaiwanPlace(text) {
        var raw = (text || "").trim();
        if (!raw) return null;

        // 1. Direct coordinate "lat, lng"
        var coordMatch = raw.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
        if (coordMatch) {
            return { lat: parseFloat(coordMatch[1]), lng: parseFloat(coordMatch[2]), name: raw };
        }

        // 2. Built-in popular cities & landmarks (臺 -> 台)
        var simplified = raw.replace(/臺/g, "台").replace(/\s+/g, "");
        if (TAIWAN_PLACES[simplified]) {
            var p = TAIWAN_PLACES[simplified];
            return { lat: p.lat, lng: p.lng, name: p.name };
        }

        // 3. Exact station match
        var norm = raw.replace(/台/g, "臺").replace(/(測站|區|鄉|鎮|市)$/g, "").toLowerCase();
        var stationMatch = state.stations.find(function (st) {
            var sn = st.siteName.replace(/台/g, "臺").toLowerCase();
            return sn === norm || (st.county.replace(/台/g, "臺").toLowerCase() + sn) === raw.replace(/台/g, "臺").toLowerCase();
        });
        if (stationMatch) {
            return {
                lat: stationMatch.latitude,
                lng: stationMatch.longitude,
                name: stationMatch.county + " " + stationMatch.siteName
            };
        }

        // 4. County centroid match from live 84 stations
        var countyNorm = raw.replace(/台/g, "臺").replace(/(縣|市)$/g, "");
        var countyStations = state.stations.filter(function (st) {
            return st.county.replace(/台/g, "臺").replace(/(縣|市)$/g, "") === countyNorm;
        });
        if (countyStations.length > 0) {
            var latAvg = 0, lngAvg = 0;
            for (var i = 0; i < countyStations.length; i++) {
                latAvg += countyStations[i].latitude;
                lngAvg += countyStations[i].longitude;
            }
            return {
                lat: latAvg / countyStations.length,
                lng: lngAvg / countyStations.length,
                name: countyStations[0].county
            };
        }

        // 5. Partial station name match
        var partial = state.stations.find(function (st) {
            return st.siteName.replace(/台/g, "臺").toLowerCase().indexOf(norm) !== -1;
        });
        if (partial && norm.length >= 2) {
            return {
                lat: partial.latitude,
                lng: partial.longitude,
                name: partial.county + " " + partial.siteName
            };
        }

        return null;
    }

    function formatDurationMinutes(seconds) {
        var mins = Math.max(1, Math.round(seconds / 60));
        if (mins < 60) return "約 " + mins + " 分鐘";
        var h = Math.floor(mins / 60);
        var m = mins % 60;
        return "約 " + h + " 小時 " + (m > 0 ? (m + " 分") : "");
    }

    var CLEAN_MAP_STYLE = [
        { featureType: "poi", elementType: "labels", stylers: [{ visibility: "off" }] },
        { featureType: "transit", elementType: "labels", stylers: [{ visibility: "off" }] },
        { featureType: "water", elementType: "geometry", stylers: [{ color: "#dbeafe" }] },
        { featureType: "landscape", elementType: "geometry", stylers: [{ color: "#f8fafc" }] },
        { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#e2e8f0" }] },
        { featureType: "road.arterial", elementType: "geometry", stylers: [{ color: "#f1f5f9" }] }
    ];

    function escapeHtml(str) {
        if (str === null || str === undefined) return "";
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function getAqiRgb(aqi) {
        var stops = [
            { v: 0, r: 22, g: 163, b: 74 },
            { v: 50, r: 34, g: 197, b: 94 },
            { v: 75, r: 234, g: 179, b: 8 },
            { v: 100, r: 245, g: 158, b: 11 },
            { v: 130, r: 249, g: 115, b: 22 },
            { v: 165, r: 220, g: 38, b: 38 },
            { v: 220, r: 126, g: 34, b: 206 },
            { v: 320, r: 127, g: 29, b: 29 }
        ];
        if (aqi <= stops[0].v) return stops[0];
        for (var i = 0; i < stops.length - 1; i++) {
            var a = stops[i];
            var b = stops[i + 1];
            if (aqi <= b.v) {
                var t = (aqi - a.v) / (b.v - a.v);
                return {
                    r: Math.round(a.r + (b.r - a.r) * t),
                    g: Math.round(a.g + (b.g - a.g) * t),
                    b: Math.round(a.b + (b.b - a.b) * t)
                };
            }
        }
        return stops[stops.length - 1];
    }

    function showMapAlert(message) {
        var el = document.getElementById("map-alert");
        if (!el) return;
        el.innerHTML = "<strong>提示：</strong>" + escapeHtml(message);
        el.classList.add("show");
    }

    function hideMapAlert() {
        var el = document.getElementById("map-alert");
        if (!el) return;
        el.classList.remove("show");
    }

    function showRouteNotice(message) {
        var el = document.getElementById("route-notice");
        if (!el) return;
        if (!message) {
            el.classList.remove("show");
            el.textContent = "";
            return;
        }
        el.textContent = message;
        el.classList.add("show");
    }

    window.showMapAlert = showMapAlert;

    window.gm_authFailure = function () {
        showMapAlert("Google Maps API 驗證失敗。請確認 Key 已在 Google Cloud Console 啟用「Maps JavaScript API」（及「Geocoding API」），且 HTTP 參照網址限制包含目前網域。");
    };

    function buildStationMarkerIcon(aqi, color) {
        var textColor = (aqi > 50 && aqi <= 100) ? "#1e293b" : "#ffffff";
        var label = Math.round(aqi);
        var svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 34 34">' +
            '<circle cx="17" cy="17" r="14" fill="' + color + '" stroke="#ffffff" stroke-width="2.5"/>' +
            '<text x="17" y="21" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="11.5" font-weight="700" fill="' + textColor + '">' + label + '</text>' +
            '</svg>';
        return {
            url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
            scaledSize: new google.maps.Size(34, 34),
            anchor: new google.maps.Point(17, 17)
        };
    }

    function buildWindMarkerIcon(windDirection) {
        var blowTo = (windDirection + 180) % 360;
        var svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="38" height="38" viewBox="0 0 38 38">' +
            '<g transform="rotate(' + blowTo + ' 19 19)">' +
            '<path d="M19 3 L23 11 L20.2 11 L20.2 17 L17.8 17 L17.8 11 L15 11 Z" fill="#0f172a" stroke="#ffffff" stroke-width="0.9"/>' +
            '</g>' +
            '</svg>';
        return {
            url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
            scaledSize: new google.maps.Size(38, 38),
            anchor: new google.maps.Point(19, 19)
        };
    }

    function buildTargetMarkerIcon(color) {
        var svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="48" viewBox="0 0 40 48">' +
            '<path d="M20 2 C10.6 2 3 9.6 3 19 C3 31 20 46 20 46 C20 46 37 31 37 19 C37 9.6 29.4 2 20 2 Z" fill="' + color + '" stroke="#0f172a" stroke-width="2.5"/>' +
            '<circle cx="20" cy="19" r="7" fill="#ffffff"/>' +
            '<circle cx="20" cy="19" r="3.2" fill="#0f172a"/>' +
            '</svg>';
        return {
            url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
            scaledSize: new google.maps.Size(36, 44),
            anchor: new google.maps.Point(18, 43)
        };
    }

    function buildEndpointIcon(letter, bgColor) {
        var svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="38" height="46" viewBox="0 0 38 46">' +
            '<path d="M19 2 C10 2 3 9 3 18 C3 29.5 19 44 19 44 C19 44 35 29.5 35 18 C35 9 28 2 19 2 Z" fill="' + bgColor + '" stroke="#ffffff" stroke-width="2.5"/>' +
            '<text x="19" y="23" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="14" font-weight="800" fill="#ffffff">' + letter + '</text>' +
            '</svg>';
        return {
            url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
            scaledSize: new google.maps.Size(36, 44),
            anchor: new google.maps.Point(18, 43)
        };
    }

    function buildHoverDotIcon(color) {
        var svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">' +
            '<circle cx="12" cy="12" r="9" fill="' + color + '" stroke="#0f172a" stroke-width="2.5"/>' +
            '<circle cx="12" cy="12" r="3.5" fill="#ffffff"/>' +
            '</svg>';
        return {
            url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
            scaledSize: new google.maps.Size(22, 22),
            anchor: new google.maps.Point(11, 11)
        };
    }

    function buildMicroSensorIcon(color) {
        var svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 14 14">' +
            '<circle cx="7" cy="7" r="5" fill="' + color + '" stroke="#ffffff" stroke-width="1.5" fill-opacity="0.9"/>' +
            '</svg>';
        return {
            url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
            scaledSize: new google.maps.Size(13, 13),
            anchor: new google.maps.Point(6.5, 6.5)
        };
    }

    function getDoseRiskClass(riskLevel) {
        if (riskLevel === "低暴露") return "dose-risk-low";
        if (riskLevel === "中度暴露") return "dose-risk-mid";
        if (riskLevel === "高暴露") return "dose-risk-high";
        return "dose-risk-extreme";
    }

    function createAqiCanvasOverlay() {
        function AqiCanvasOverlay() {
            this.canvas = null;
            this.visible = state.showHeatmap;
        }
        AqiCanvasOverlay.prototype = new google.maps.OverlayView();

        AqiCanvasOverlay.prototype.onAdd = function () {
            var canvas = document.createElement("canvas");
            canvas.style.position = "absolute";
            canvas.style.pointerEvents = "none";
            canvas.style.opacity = "0.52";
            canvas.style.filter = "blur(6px)";
            this.canvas = canvas;
            this.getPanes().overlayLayer.appendChild(canvas);
        };

        AqiCanvasOverlay.prototype.onRemove = function () {
            if (this.canvas && this.canvas.parentNode) {
                this.canvas.parentNode.removeChild(this.canvas);
            }
            this.canvas = null;
        };

        AqiCanvasOverlay.prototype.setVisible = function (visible) {
            this.visible = visible;
            if (this.canvas) {
                this.canvas.style.display = visible ? "block" : "none";
            }
            if (visible) this.draw();
        };

        AqiCanvasOverlay.prototype.draw = function () {
            if (!this.canvas || !this.visible || !state.stations.length) return;
            var projection = this.getProjection();
            var bounds = state.map.getBounds();
            if (!projection || !bounds) return;

            var sw = projection.fromLatLngToDivPixel(bounds.getSouthWest());
            var ne = projection.fromLatLngToDivPixel(bounds.getNorthEast());
            var width = Math.max(1, Math.round(ne.x - sw.x));
            var height = Math.max(1, Math.round(sw.y - ne.y));

            this.canvas.style.left = Math.round(sw.x) + "px";
            this.canvas.style.top = Math.round(ne.y) + "px";
            this.canvas.style.width = width + "px";
            this.canvas.style.height = height + "px";

            var gridW = 130;
            var gridH = Math.max(60, Math.round(gridW * (height / width)));
            this.canvas.width = gridW;
            this.canvas.height = gridH;

            var ctx = this.canvas.getContext("2d");
            var img = ctx.createImageData(gridW, gridH);
            var data = img.data;

            var south = bounds.getSouthWest().lat();
            var west = bounds.getSouthWest().lng();
            var north = bounds.getNorthEast().lat();
            var east = bounds.getNorthEast().lng();
            var latSpan = north - south;
            var lngSpan = east - west;

            var stations = state.stations;
            var count = stations.length;
            var useWind = state.mode === "wind_idw";
            var stMeta = new Array(count);

            for (var s = 0; s < count; s++) {
                var st = stations[s];
                var hasWind = useWind && st.windSpeed !== null && st.windDirection !== null && st.windSpeed > 0.1;
                var transportRad = hasWind ? ((st.windDirection + 180) % 360) * Math.PI / 180 : 0;
                stMeta[s] = {
                    lat: st.latitude,
                    lng: st.longitude,
                    aqi: st.aqi,
                    hasWind: hasWind,
                    wx: hasWind ? Math.sin(transportRad) : 0,
                    wy: hasWind ? Math.cos(transportRad) : 0,
                    speedScale: hasWind ? Math.min(st.windSpeed / 5.0, 1.0) : 0
                };
            }

            var kmPerLat = 111.0;
            var kmPerLng = 101.6;
            var maxReachKm = 36.0;
            var fadeStartKm = 20.0;

            for (var py = 0; py < gridH; py++) {
                var lat = north - ((py + 0.5) / gridH) * latSpan;
                for (var px = 0; px < gridW; px++) {
                    var lng = west + ((px + 0.5) / gridW) * lngSpan;
                    var minDist = 1e9;
                    var wSum = 0;
                    var valSum = 0;

                    for (var i = 0; i < count; i++) {
                        var m = stMeta[i];
                        var dy = (lat - m.lat) * kmPerLat;
                        var dx = (lng - m.lng) * kmPerLng;
                        var distSq = dx * dx + dy * dy;
                        if (distSq > maxReachKm * maxReachKm * 2.2) continue;

                        var dist = Math.sqrt(distSq);
                        if (dist < minDist) minDist = dist;

                        var w = 1.0 / (distSq + 1.2);
                        if (m.hasWind && dist > 0.1) {
                            var cosAlign = (dx * m.wx + dy * m.wy) / dist;
                            w *= (1.0 + 0.45 * m.speedScale * cosAlign);
                        }
                        wSum += w;
                        valSum += w * m.aqi;
                    }

                    if (minDist > maxReachKm || wSum <= 0) continue;

                    var rgb = getAqiRgb(valSum / wSum);
                    var alpha = 215;
                    if (minDist > fadeStartKm) {
                        alpha = Math.round(215 * (1 - (minDist - fadeStartKm) / (maxReachKm - fadeStartKm)));
                    }
                    if (alpha <= 0) continue;

                    var idx = (py * gridW + px) * 4;
                    data[idx] = rgb.r;
                    data[idx + 1] = rgb.g;
                    data[idx + 2] = rgb.b;
                    data[idx + 3] = alpha;
                }
            }
            ctx.putImageData(img, 0, 0);
        };

        return new AqiCanvasOverlay();
    }

    window.initAqiGoogleMap = function () {
        var mapEl = document.getElementById("google-map");
        if (!mapEl) return;

        state.map = new google.maps.Map(mapEl, {
            center: TAIWAN_CENTER,
            zoom: 8,
            minZoom: 6,
            maxZoom: 18,
            styles: CLEAN_MAP_STYLE,
            mapTypeControl: true,
            mapTypeControlOptions: { position: google.maps.ControlPosition.RIGHT_BOTTOM },
            streetViewControl: false,
            fullscreenControl: true,
            fullscreenControlOptions: { position: google.maps.ControlPosition.RIGHT_BOTTOM },
            clickableIcons: false
        });

        state.geocoder = new google.maps.Geocoder();
        state.directionsService = new google.maps.DirectionsService();
        state.infoWindow = new google.maps.InfoWindow();

        state.canvasOverlay = createAqiCanvasOverlay();
        state.canvasOverlay.setMap(state.map);

        state.map.addListener("idle", function () {
            if (state.canvasOverlay && state.showHeatmap) {
                state.canvasOverlay.draw();
            }
        });

        state.map.addListener("click", function (event) {
            var lat = event.latLng.lat();
            var lng = event.latLng.lng();

            if (state.activeTab === "route" && state.pickingEndpoint) {
                setPickedRouteEndpoint(state.pickingEndpoint, lat, lng);
                return;
            }

            if (state.activeTab === "route") {
                // Convenient UX: in route mode, clicking map sets A if empty, else B!
                if (!state.originPoint) {
                    setPickedRouteEndpoint("origin", lat, lng);
                } else if (!state.destPoint) {
                    setPickedRouteEndpoint("destination", lat, lng);
                } else {
                    runLocalEstimate(lat, lng, null);
                }
                return;
            }

            runLocalEstimate(lat, lng, null);
        });

        initProfileChart();
        bindUiEvents();
        loadStaticSnapshot(false);
    };

    function initProfileChart() {
        var canvas = document.getElementById("route-profile-canvas");
        if (!canvas || !window.RouteProfileChart) return;

        state.profileChart = new window.RouteProfileChart(canvas, {
            onHoverSample: function (sample) {
                showRouteHoverOnMap(sample);
                updateChartReadout(sample);
            },
            onClickSample: function (sample) {
                if (state.map && sample) {
                    state.map.panTo({ lat: sample.latitude, lng: sample.longitude });
                    showRouteHoverOnMap(sample);
                    updateChartReadout(sample);
                }
            },
            onLeave: function () {
                hideRouteHoverOnMap();
            }
        });

        window.addEventListener("resize", function () {
            if (state.profileChart) state.profileChart.render();
        });
    }

    function bindUiEvents() {
        var btnStations = document.getElementById("toggle-stations");
        var btnHeatmap = document.getElementById("toggle-heatmap");
        var btnWind = document.getElementById("toggle-wind");
        var btnMicro = document.getElementById("toggle-micro");
        var btnRefresh = document.getElementById("btn-refresh");
        var btnLocate = document.getElementById("btn-locate-me");

        btnStations.addEventListener("click", function () {
            state.showStations = !state.showStations;
            btnStations.classList.toggle("active", state.showStations);
            updateMarkerVisibility();
        });

        btnHeatmap.addEventListener("click", function () {
            state.showHeatmap = !state.showHeatmap;
            btnHeatmap.classList.toggle("active", state.showHeatmap);
            if (state.canvasOverlay) state.canvasOverlay.setVisible(state.showHeatmap);
        });

        btnWind.addEventListener("click", function () {
            state.showWind = !state.showWind;
            btnWind.classList.toggle("active", state.showWind);
            updateMarkerVisibility();
        });

        if (btnMicro) {
            btnMicro.addEventListener("click", function () {
                state.showMicro = !state.showMicro;
                btnMicro.classList.toggle("active", state.showMicro);
                if (state.showMicro && !state.microLoaded) {
                    loadMicroSensors();
                } else {
                    updateMicroMarkerVisibility();
                }
            });
        }

        btnRefresh.addEventListener("click", function () {
            loadStaticSnapshot(true);
        });

        btnLocate.addEventListener("click", locateCurrentUser);

        // Mode tabs (Single Point vs Route A -> B)
        var tabSingle = document.getElementById("tab-single-mode");
        var tabRoute = document.getElementById("tab-route-mode");
        tabSingle.addEventListener("click", function () { switchSidebarTab("single"); });
        tabRoute.addEventListener("click", function () { switchSidebarTab("route"); });

        // Algorithm switcher (Wind-IDW | Standard IDW | Ordinary Kriging)
        var modeWindBtn = document.getElementById("mode-wind-idw");
        var modeIdwBtn = document.getElementById("mode-idw");
        var modeKrigingBtn = document.getElementById("mode-kriging");
        var kSelect = document.getElementById("k-neighbors-select");

        function switchMode(newMode) {
            state.mode = newMode;
            modeWindBtn.classList.toggle("active", newMode === "wind_idw");
            modeIdwBtn.classList.toggle("active", newMode === "idw");
            if (modeKrigingBtn) modeKrigingBtn.classList.toggle("active", newMode === "kriging");
            if (state.canvasOverlay && state.showHeatmap) state.canvasOverlay.draw();
            if (state.lastSelectedPoint) {
                runLocalEstimate(state.lastSelectedPoint.lat, state.lastSelectedPoint.lng, state.lastSelectedPoint.name);
            }
            if (state.routeCandidates.length > 0) {
                recalculateExistingRoutes();
            }
        }

        modeWindBtn.addEventListener("click", function () { switchMode("wind_idw"); });
        modeIdwBtn.addEventListener("click", function () { switchMode("idw"); });
        if (modeKrigingBtn) modeKrigingBtn.addEventListener("click", function () { switchMode("kriging"); });

        // Personal sensitive persona selector (persisted in localStorage)
        try {
            var savedPersona = localStorage.getItem("aqi_auto_persona");
            if (savedPersona) state.persona = savedPersona;
        } catch (e) { }

        var personaBtns = document.querySelectorAll(".persona-btn");
        for (var pb = 0; pb < personaBtns.length; pb++) {
            personaBtns[pb].classList.toggle("active", personaBtns[pb].getAttribute("data-persona") === state.persona);
            personaBtns[pb].addEventListener("click", function () {
                state.persona = this.getAttribute("data-persona") || "general";
                try { localStorage.setItem("aqi_auto_persona", state.persona); } catch (e) { }
                for (var p2 = 0; p2 < personaBtns.length; p2++) {
                    personaBtns[p2].classList.toggle("active", personaBtns[p2] === this);
                }
                if (state.lastSelectedPoint) {
                    runLocalEstimate(state.lastSelectedPoint.lat, state.lastSelectedPoint.lng, state.lastSelectedPoint.name);
                }
                if (state.routeCandidates.length > 0) {
                    recalculateExistingRoutes();
                }
            });
        }

        kSelect.addEventListener("change", function () {
            state.k = parseInt(kSelect.value, 10) || 4;
            if (state.lastSelectedPoint) {
                runLocalEstimate(state.lastSelectedPoint.lat, state.lastSelectedPoint.lng, state.lastSelectedPoint.name);
            }
            if (state.routeCandidates.length > 0) {
                recalculateExistingRoutes();
            }
        });

        // Route Planner events
        var originInput = document.getElementById("route-origin-input");
        var destInput = document.getElementById("route-dest-input");
        var pickOriginBtn = document.getElementById("btn-pick-origin");
        var pickDestBtn = document.getElementById("btn-pick-dest");
        var swapBtn = document.getElementById("btn-swap-endpoints");
        var calcRouteBtn = document.getElementById("btn-calc-route");
        var clearRouteBtn = document.getElementById("btn-clear-route");

        originInput.addEventListener("input", function () { state.originPoint = null; });
        destInput.addEventListener("input", function () { state.destPoint = null; });

        originInput.addEventListener("keydown", function (e) {
            if (e.key === "Enter") { e.preventDefault(); calculateRouteFromInputs(); }
        });
        destInput.addEventListener("keydown", function (e) {
            if (e.key === "Enter") { e.preventDefault(); calculateRouteFromInputs(); }
        });

        pickOriginBtn.addEventListener("click", function () {
            togglePickingEndpoint("origin");
        });
        pickDestBtn.addEventListener("click", function () {
            togglePickingEndpoint("destination");
        });

        swapBtn.addEventListener("click", function () {
            var tmpVal = originInput.value;
            originInput.value = destInput.value;
            destInput.value = tmpVal;
            var tmpPt = state.originPoint;
            state.originPoint = state.destPoint;
            state.destPoint = tmpPt;
            if (originInput.value.trim() && destInput.value.trim()) {
                calculateRouteFromInputs();
            }
        });

        var travelChips = document.querySelectorAll(".travel-chip");
        for (var i = 0; i < travelChips.length; i++) {
            travelChips[i].addEventListener("click", function () {
                state.travelMode = this.getAttribute("data-travel") || "DRIVING";
                for (var j = 0; j < travelChips.length; j++) {
                    travelChips[j].classList.toggle("active", travelChips[j] === this);
                }
                if (originInput.value.trim() && destInput.value.trim()) {
                    calculateRouteFromInputs();
                }
            });
        }

        calcRouteBtn.addEventListener("click", calculateRouteFromInputs);
        clearRouteBtn.addEventListener("click", clearRouteState);

        // Chart metric toggle (AQI / PM2.5)
        var metricAqiBtn = document.getElementById("chart-metric-aqi");
        var metricPm25Btn = document.getElementById("chart-metric-pm25");
        metricAqiBtn.addEventListener("click", function () {
            state.chartMetric = "aqi";
            metricAqiBtn.classList.add("active");
            metricPm25Btn.classList.remove("active");
            if (state.profileChart) state.profileChart.setMetric("aqi");
        });
        metricPm25Btn.addEventListener("click", function () {
            state.chartMetric = "pm25";
            metricPm25Btn.classList.add("active");
            metricAqiBtn.classList.remove("active");
            if (state.profileChart) state.profileChart.setMetric("pm25");
        });

        // Search bar
        var searchInput = document.getElementById("location-search-input");
        var searchBtn = document.getElementById("location-search-btn");
        var suggBox = document.getElementById("search-suggestions");

        searchInput.addEventListener("input", function () {
            renderStationSuggestions(searchInput.value.trim());
        });

        searchInput.addEventListener("keydown", function (e) {
            if (e.key === "Enter") {
                e.preventDefault();
                suggBox.classList.remove("open");
                performLocationSearch(searchInput.value.trim());
            }
        });

        searchBtn.addEventListener("click", function () {
            suggBox.classList.remove("open");
            performLocationSearch(searchInput.value.trim());
        });

        document.addEventListener("click", function (e) {
            if (!e.target.closest(".search-box-wrap")) {
                suggBox.classList.remove("open");
            }
        });

        // About modal
        var aboutBtn = document.getElementById("btn-open-about");
        var aboutModal = document.getElementById("about-modal");
        var aboutClose = document.getElementById("btn-close-about");
        if (aboutBtn && aboutModal && aboutClose) {
            aboutBtn.addEventListener("click", function () { aboutModal.classList.add("open"); });
            aboutClose.addEventListener("click", function () { aboutModal.classList.remove("open"); });
            aboutModal.addEventListener("click", function (e) {
                if (e.target === aboutModal) aboutModal.classList.remove("open");
            });
        }
    }

    function switchSidebarTab(tab) {
        state.activeTab = tab === "route" ? "route" : "single";
        setPickingEndpoint(null);

        var tabSingle = document.getElementById("tab-single-mode");
        var tabRoute = document.getElementById("tab-route-mode");
        var routePanel = document.getElementById("route-panel");
        var singlePanel = document.getElementById("single-estimate-panel");
        var refCard = document.getElementById("ref-stations-card");

        tabSingle.classList.toggle("active", state.activeTab === "single");
        tabRoute.classList.toggle("active", state.activeTab === "route");
        tabSingle.setAttribute("aria-selected", state.activeTab === "single" ? "true" : "false");
        tabRoute.setAttribute("aria-selected", state.activeTab === "route" ? "true" : "false");

        routePanel.style.display = state.activeTab === "route" ? "block" : "none";
        singlePanel.style.display = state.activeTab === "single" ? "block" : "none";
        if (state.activeTab === "route") {
            refCard.style.display = "none";
            if (state.profileChart && state.routeCandidates.length > 0) {
                setTimeout(function () { state.profileChart.render(); }, 30);
            }
        } else if (state.lastSelectedPoint) {
            refCard.style.display = "block";
        }
    }

    function togglePickingEndpoint(which) {
        if (state.pickingEndpoint === which) {
            setPickingEndpoint(null);
        } else {
            setPickingEndpoint(which);
        }
    }

    function setPickingEndpoint(which) {
        state.pickingEndpoint = which;
        var pickOriginBtn = document.getElementById("btn-pick-origin");
        var pickDestBtn = document.getElementById("btn-pick-dest");
        if (pickOriginBtn) pickOriginBtn.classList.toggle("picking", which === "origin");
        if (pickDestBtn) pickDestBtn.classList.toggle("picking", which === "destination");

        if (state.map) {
            state.map.setOptions({ draggableCursor: which ? "crosshair" : null });
        }
        if (which === "origin") {
            showRouteNotice("請直接點擊地圖上任意位置作為「起點 A」。");
        } else if (which === "destination") {
            showRouteNotice("請直接點擊地圖上任意位置作為「終點 B」。");
        }
    }

    function setPickedRouteEndpoint(which, lat, lng) {
        var label = lat.toFixed(4) + ", " + lng.toFixed(4);
        var pt = { lat: lat, lng: lng, name: label };

        if (which === "origin") {
            state.originPoint = pt;
            document.getElementById("route-origin-input").value = label;
            if (state.routeOriginMarker) state.routeOriginMarker.setMap(null);
            state.routeOriginMarker = new google.maps.Marker({
                position: { lat: lat, lng: lng },
                map: state.map,
                icon: buildEndpointIcon("A", "#16a34a"),
                title: "起點 A",
                zIndex: 60
            });
        } else {
            state.destPoint = pt;
            document.getElementById("route-dest-input").value = label;
            if (state.routeDestMarker) state.routeDestMarker.setMap(null);
            state.routeDestMarker = new google.maps.Marker({
                position: { lat: lat, lng: lng },
                map: state.map,
                icon: buildEndpointIcon("B", "#dc2626"),
                title: "終點 B",
                zIndex: 60
            });
        }

        setPickingEndpoint(null);
        showRouteNotice("");

        if (state.originPoint && state.destPoint) {
            calculateRouteFromInputs();
        }
    }

    // =========================================================
    // Phase 2: Route Calculation, Directions + Corridor Fallback
    // =========================================================
    function resolveEndpointAsync(text, cachedPoint) {
        return new Promise(function (resolve, reject) {
            if (cachedPoint && cachedPoint.lat !== undefined && cachedPoint.lng !== undefined) {
                resolve(cachedPoint);
                return;
            }
            var trimmed = (text || "").trim();
            if (!trimmed) {
                reject(new Error("請輸入起點 A 與終點 B。"));
                return;
            }

            // 1. Free local lookup (84 stations + 22 counties + Taiwan landmarks + raw coords)
            var localHit = lookupLocalTaiwanPlace(trimmed);
            if (localHit) {
                resolve(localHit);
                return;
            }

            if (!state.geocoder) {
                reject(new Error("找不到地點「" + trimmed + "」，請輸入台灣縣市／測站名稱，或點「點地圖」直接點選。"));
                return;
            }

            var query = (trimmed.indexOf("台灣") !== -1 || trimmed.indexOf("臺灣") !== -1) ? trimmed : "台灣 " + trimmed;
            state.geocoder.geocode({ address: query, region: "TW" }, function (results, status) {
                if (status === "OK" && results && results[0]) {
                    var loc = results[0].geometry.location;
                    resolve({ lat: loc.lat(), lng: loc.lng(), name: trimmed });
                } else {
                    reject(new Error("找不到「" + trimmed + "」，請改輸入台灣縣市／測站／熱門地標（例：淡水、台北車站、台中、高雄），或按「點地圖」直接點選。"));
                }
            });
        });
    }

    function fetchOsrmRoadRoutes(originPt, destPt, travelMode) {
        var profile = travelMode === "BICYCLING" ? "bike" : (travelMode === "WALKING" ? "foot" : "driving");
        var url =
            "https://router.project-osrm.org/route/v1/" + profile + "/" +
            originPt.lng.toFixed(6) + "," + originPt.lat.toFixed(6) + ";" +
            destPt.lng.toFixed(6) + "," + destPt.lat.toFixed(6) +
            "?overview=full&geometries=geojson&alternatives=true";

        return fetch(url)
            .then(function (res) {
                if (!res.ok) throw new Error("OSRM HTTP " + res.status);
                return res.json();
            })
            .then(function (data) {
                if (!data || data.code !== "Ok" || !data.routes || data.routes.length === 0) {
                    throw new Error("NoRoadRoute");
                }
                return data.routes.map(function (rt, idx) {
                    var coords = (rt.geometry && rt.geometry.coordinates) || [];
                    var rawPath = [];
                    for (var i = 0; i < coords.length; i++) {
                        rawPath.push({ lat: coords[i][1], lng: coords[i][0] });
                    }
                    var totalKm = Math.round((rt.distance / 1000.0) * 100) / 100;
                    var durationMinutes = Math.max(1, Math.round((rt.duration || 0) / 60));
                    var durationText = formatDurationMinutes(rt.duration || 0);
                    var legSummary = (rt.legs && rt.legs[0] && rt.legs[0].summary) ? rt.legs[0].summary : "";
                    var summary = legSummary ? ("路線 " + (idx + 1) + "（" + legSummary + "）") : ("建議道路路線 " + (idx + 1));

                    return {
                        rawPath: rawPath,
                        totalKm: totalKm,
                        durationMinutes: durationMinutes,
                        durationText: durationText,
                        summary: summary
                    };
                });
            });
    }

    function calculateRouteFromInputs() {
        if (!state.stations.length) {
            showRouteNotice("測站資料尚未載入完成，請稍候再試。");
            return;
        }

        var originText = document.getElementById("route-origin-input").value.trim();
        var destText = document.getElementById("route-dest-input").value.trim();
        var statusBadge = document.getElementById("route-status-badge");
        statusBadge.textContent = "規劃計算中...";
        showRouteNotice("");
        hideMapAlert();

        Promise.all([
            resolveEndpointAsync(originText, state.originPoint),
            resolveEndpointAsync(destText, state.destPoint)
        ]).then(function (pair) {
            state.originPoint = pair[0];
            state.destPoint = pair[1];

            if (state.travelMode === "STRAIGHT") {
                runStraightCorridorRoute(state.originPoint, state.destPoint, null);
                return;
            }

            // Use free OpenStreetMap OSRM routing (real Taiwan highways/streets, zero Google Billing required!)
            fetchOsrmRoadRoutes(state.originPoint, state.destPoint, state.travelMode)
                .then(function (osrmRoutes) {
                    processOsrmRoutes(osrmRoutes, state.originPoint, state.destPoint);
                })
                .catch(function () {
                    runStraightCorridorRoute(
                        state.originPoint,
                        state.destPoint,
                        "查無連續道路路徑（例如跨海離島），已自動切換為「兩地直線空品剖面」推估。"
                    );
                });
        }).catch(function (err) {
            statusBadge.textContent = "";
            showRouteNotice(err.message);
        });
    }

    function processOsrmRoutes(osrmRoutes, originPt, destPt) {
        var candidates = [];
        for (var i = 0; i < osrmRoutes.length; i++) {
            var rt = osrmRoutes[i];
            if (!rt.rawPath || rt.rawPath.length < 2) continue;

            var sampled = window.AqiEstimator.samplePathWithSegments(rt.rawPath, 36);
            var est = window.AqiEstimator.estimateRoute({
                originName: originPt.name,
                destinationName: destPt.name,
                mode: state.mode,
                k: state.k,
                travelMode: state.travelMode,
                persona: state.persona,
                totalDistanceKm: rt.totalKm || sampled.totalDistanceKm,
                durationMinutes: rt.durationMinutes || 0,
                durationText: rt.durationText,
                summary: rt.summary,
                isRoadRoute: true,
                points: sampled.samples
            }, state.stations);

            candidates.push({
                rawPath: rt.rawPath,
                summary: rt.summary,
                durationMinutes: rt.durationMinutes || 0,
                durationText: rt.durationText,
                totalDistanceKm: est.totalDistanceKm,
                isRoadRoute: true,
                segments: sampled.segments,
                samplesInput: sampled.samples,
                result: est
            });
        }

        if (candidates.length === 0) {
            runStraightCorridorRoute(originPt, destPt, "無法解析道路折點，已自動切換為直線剖面推估。");
            return;
        }
        applyRouteCandidates(candidates, "");
    }

    function runStraightCorridorRoute(originPt, destPt, noticeMsg) {
        var rawPath = window.AqiEstimator.buildCorridorPath(originPt, destPt, 28);
        var sampled = window.AqiEstimator.samplePathWithSegments(rawPath, 28);
        var est = window.AqiEstimator.estimateRoute({
            originName: originPt.name,
            destinationName: destPt.name,
            mode: state.mode,
            k: state.k,
            travelMode: "STRAIGHT",
            persona: state.persona,
            totalDistanceKm: sampled.totalDistanceKm,
            durationMinutes: 0,
            durationText: "直線剖面",
            summary: "兩地直線剖面",
            isRoadRoute: false,
            points: sampled.samples
        }, state.stations);

        var candidates = [{
            rawPath: rawPath,
            summary: "兩地直線剖面",
            durationMinutes: 0,
            durationText: "直線距離",
            totalDistanceKm: est.totalDistanceKm,
            isRoadRoute: false,
            segments: sampled.segments,
            samplesInput: sampled.samples,
            result: est
        }];

        applyRouteCandidates(candidates, noticeMsg || "");
    }

    function recalculateExistingRoutes() {
        if (!state.routeCandidates.length) return;
        for (var i = 0; i < state.routeCandidates.length; i++) {
            var c = state.routeCandidates[i];
            c.result = window.AqiEstimator.estimateRoute({
                originName: c.result.originName,
                destinationName: c.result.destinationName,
                mode: state.mode,
                k: state.k,
                travelMode: c.isRoadRoute ? state.travelMode : "STRAIGHT",
                persona: state.persona,
                totalDistanceKm: c.totalDistanceKm,
                durationMinutes: c.durationMinutes || 0,
                durationText: c.durationText,
                summary: c.summary,
                isRoadRoute: c.isRoadRoute,
                points: c.samplesInput
            }, state.stations);
        }
        renderRouteAlternatives();
        selectActiveRoute(state.activeRouteIndex, false);
    }

    function applyRouteCandidates(candidates, noticeMsg) {
        state.routeCandidates = candidates;
        // Pick cleanest (lowest average AQI) route by default
        var bestIdx = 0;
        for (var i = 1; i < candidates.length; i++) {
            if (candidates[i].result.averageAqi < candidates[bestIdx].result.averageAqi) {
                bestIdx = i;
            }
        }
        state.activeRouteIndex = bestIdx;

        document.getElementById("route-status-badge").textContent =
            candidates[0].isRoadRoute ? ("找到 " + candidates.length + " 條路線") : "直線剖面推估";
        showRouteNotice(noticeMsg);
        document.getElementById("route-results-wrap").style.display = "block";

        renderRouteAlternatives();
        selectActiveRoute(bestIdx, true);
    }

    function renderRouteAlternatives() {
        var listEl = document.getElementById("route-alt-list");
        if (!listEl) return;

        var bestAvg = Infinity;
        for (var i = 0; i < state.routeCandidates.length; i++) {
            if (state.routeCandidates[i].result.averageAqi < bestAvg) {
                bestAvg = state.routeCandidates[i].result.averageAqi;
            }
        }

        var html = "";
        for (var j = 0; j < state.routeCandidates.length; j++) {
            var c = state.routeCandidates[j];
            var r = c.result;
            var isCleanest = state.routeCandidates.length > 1 && r.averageAqi <= bestAvg + 0.05;
            var isActive = j === state.activeRouteIndex;

            var doseBadge = r.estimatedPm25DoseUg !== null && r.estimatedPm25DoseUg !== undefined
                ? (" · 吸入 " + r.estimatedPm25DoseUg + "μg")
                : "";
            html +=
                '<div class="route-alt-card' + (isActive ? ' active' : '') + '" data-route-idx="' + j + '">' +
                '<div class="route-alt-top">' +
                '<span class="route-alt-title">' + escapeHtml(c.summary) + '</span>' +
                (isCleanest ? '<span class="cleanest-badge">🌿 空氣較佳</span>' : '<span class="muted-text">' + escapeHtml(r.overallStatus) + '</span>') +
                '</div>' +
                '<div class="route-alt-meta">' +
                '<span>' + r.totalDistanceKm.toFixed(1) + ' km' + (c.durationText ? (' · ' + escapeHtml(c.durationText)) : '') + '</span>' +
                '<span><strong style="color:' + r.overallColor + ';">AQI ' + r.averageAqi + '</strong>' + doseBadge + '</span>' +
                '</div></div>';
        }
        listEl.innerHTML = html;

        var cards = listEl.querySelectorAll(".route-alt-card");
        for (var k = 0; k < cards.length; k++) {
            cards[k].addEventListener("click", function () {
                var idx = parseInt(this.getAttribute("data-route-idx"), 10);
                selectActiveRoute(idx, false);
            });
        }
    }

    function selectActiveRoute(idx, shouldFitBounds) {
        if (idx < 0 || idx >= state.routeCandidates.length) return;
        state.activeRouteIndex = idx;

        var cards = document.querySelectorAll(".route-alt-card");
        for (var i = 0; i < cards.length; i++) {
            cards[i].classList.toggle("active", i === idx);
        }

        var active = state.routeCandidates[idx];
        var r = active.result;

        var avgEl = document.getElementById("route-avg-aqi");
        avgEl.textContent = r.averageAqi;
        avgEl.style.color = r.overallColor;

        var maxEl = document.getElementById("route-max-aqi");
        maxEl.textContent = Math.round(r.maxAqi);
        maxEl.style.color = window.AqiEstimator.getColor(r.maxAqi);
        document.getElementById("route-max-lbl").textContent = "最高 AQI (" + r.maxAqiDistanceKm.toFixed(1) + "km)";

        document.getElementById("route-avg-pm25").textContent = r.averagePm25 !== null ? (r.averagePm25 + " μg/m³") : "--";
        var doseEl = document.getElementById("route-dose-pm25");
        var doseLbl = document.getElementById("route-dose-lbl");
        if (doseEl && doseLbl) {
            if (r.estimatedPm25DoseUg !== null && r.estimatedPm25DoseUg !== undefined) {
                doseEl.innerHTML = r.estimatedPm25DoseUg.toFixed(1) + ' μg<span class="dose-risk-pill ' + getDoseRiskClass(r.exposureRiskLevel) + '">' + escapeHtml(r.exposureRiskLevel) + '</span>';
            } else {
                doseEl.textContent = "--";
            }
            doseLbl.textContent = "預估 PM2.5 吸入量";
        }
        document.getElementById("route-advice-box").textContent = r.exposureAdvice;

        drawRoutesOnMap(shouldFitBounds);

        if (state.profileChart) {
            state.profileChart.setData(r.samples, state.chartMetric);
        }
        document.getElementById("chart-hover-readout").innerHTML =
            '<span>👆 移動滑鼠或點擊折線圖，可即時對應地圖上的里程位置</span>';
    }

    function clearRouteGraphics() {
        for (var i = 0; i < state.routePolylines.length; i++) {
            state.routePolylines[i].setMap(null);
        }
        state.routePolylines = [];
        if (state.routeOriginMarker) {
            state.routeOriginMarker.setMap(null);
            state.routeOriginMarker = null;
        }
        if (state.routeDestMarker) {
            state.routeDestMarker.setMap(null);
            state.routeDestMarker = null;
        }
        hideRouteHoverOnMap();
    }

    function clearRouteState() {
        clearRouteGraphics();
        state.originPoint = null;
        state.destPoint = null;
        state.routeCandidates = [];
        state.activeRouteIndex = 0;
        setPickingEndpoint(null);
        document.getElementById("route-origin-input").value = "";
        document.getElementById("route-dest-input").value = "";
        document.getElementById("route-status-badge").textContent = "";
        document.getElementById("route-results-wrap").style.display = "none";
        showRouteNotice("");
    }

    function drawRoutesOnMap(shouldFitBounds) {
        clearRouteGraphics();
        clearEstimationGraphics();

        if (!state.routeCandidates.length) return;
        var active = state.routeCandidates[state.activeRouteIndex];
        var samples = active.result.samples;

        // 1. Draw non-active alternative routes as subtle clickable dashed gray lines
        for (var a = 0; a < state.routeCandidates.length; a++) {
            if (a === state.activeRouteIndex) continue;
            (function (altIdx, cand) {
                var altLine = new google.maps.Polyline({
                    path: cand.rawPath,
                    strokeColor: "#64748b",
                    strokeOpacity: 0.45,
                    strokeWeight: 5,
                    map: state.map,
                    zIndex: 20
                });
                altLine.addListener("click", function () {
                    selectActiveRoute(altIdx, false);
                });
                state.routePolylines.push(altLine);
            })(a, state.routeCandidates[a]);
        }

        // 2. White outer casing for crisp visual contrast
        var casing = new google.maps.Polyline({
            path: active.rawPath,
            strokeColor: "#ffffff",
            strokeOpacity: 0.92,
            strokeWeight: 9,
            map: state.map,
            zIndex: 28
        });
        state.routePolylines.push(casing);

        // 3. Draw AQI color-coded segments hugging actual road curves
        for (var s = 0; s < active.segments.length; s++) {
            (function (segIdx) {
                var seg = active.segments[segIdx];
                var s1 = samples[segIdx];
                var s2 = samples[segIdx + 1] || s1;
                var segAqi = (s1.aqi + s2.aqi) * 0.5;
                var segColor = window.AqiEstimator.getColor(segAqi);

                var segLine = new google.maps.Polyline({
                    path: seg.path,
                    strokeColor: segColor,
                    strokeOpacity: 0.96,
                    strokeWeight: 5.5,
                    map: state.map,
                    zIndex: 32
                });

                segLine.addListener("click", function (ev) {
                    if (state.profileChart) state.profileChart.setActiveIndex(segIdx);
                    showRouteHoverOnMap(s1);
                    updateChartReadout(s1);
                    var infoHtml =
                        '<div style="font-family:Segoe UI,Microsoft JhengHei,sans-serif;font-size:12.5px;min-width:170px;">' +
                        '<div style="font-weight:700;color:#0f172a;margin-bottom:4px;">沿途里程約 ' + s1.distanceKm.toFixed(1) + ' km</div>' +
                        '<div><span style="background:' + s1.color + ';color:#fff;font-weight:700;padding:1px 8px;border-radius:999px;">AQI ' + Math.round(s1.aqi) + '</span> ' + escapeHtml(s1.status) + '</div>' +
                        '<div style="color:#475569;margin-top:4px;">PM2.5：' + (s1.pm25 !== null ? s1.pm25 + ' μg/m³' : '--') + '<br/>鄰近測站：' + escapeHtml(s1.nearestStationName) + ' (' + s1.nearestDistanceKm + 'km)</div>' +
                        '</div>';
                    state.infoWindow.setContent(infoHtml);
                    state.infoWindow.setPosition(ev.latLng);
                    state.infoWindow.open(state.map);
                });

                state.routePolylines.push(segLine);
            })(s);
        }

        // 4. Origin A & Destination B markers
        var firstPt = samples[0];
        var lastPt = samples[samples.length - 1];
        state.routeOriginMarker = new google.maps.Marker({
            position: { lat: firstPt.latitude, lng: firstPt.longitude },
            map: state.map,
            icon: buildEndpointIcon("A", "#16a34a"),
            title: "起點 A：" + active.result.originName + "（AQI " + Math.round(firstPt.aqi) + "）",
            zIndex: 60
        });
        state.routeDestMarker = new google.maps.Marker({
            position: { lat: lastPt.latitude, lng: lastPt.longitude },
            map: state.map,
            icon: buildEndpointIcon("B", "#dc2626"),
            title: "終點 B：" + active.result.destinationName + "（AQI " + Math.round(lastPt.aqi) + "）",
            zIndex: 60
        });

        if (shouldFitBounds) {
            var bounds = new google.maps.LatLngBounds();
            for (var b = 0; b < active.rawPath.length; b++) {
                bounds.extend(active.rawPath[b]);
            }
            state.map.fitBounds(bounds, { top: 75, right: 40, bottom: 75, left: 40 });
        }
    }

    function showRouteHoverOnMap(sample) {
        if (!sample || !state.map) return;
        var pos = { lat: sample.latitude, lng: sample.longitude };
        if (!state.routeHoverMarker) {
            state.routeHoverMarker = new google.maps.Marker({
                position: pos,
                map: state.map,
                icon: buildHoverDotIcon(sample.color),
                clickable: false,
                zIndex: 70
            });
        } else {
            state.routeHoverMarker.setPosition(pos);
            state.routeHoverMarker.setIcon(buildHoverDotIcon(sample.color));
            state.routeHoverMarker.setMap(state.map);
        }
    }

    function hideRouteHoverOnMap() {
        if (state.routeHoverMarker) {
            state.routeHoverMarker.setMap(null);
        }
    }

    function updateChartReadout(sample) {
        var el = document.getElementById("chart-hover-readout");
        if (!el || !sample) return;
        var pmText = sample.pm25 !== null && sample.pm25 !== undefined ? (sample.pm25 + " μg/m³") : "--";
        el.innerHTML =
            '<span><strong>' + sample.distanceKm.toFixed(1) + ' km</strong>｜鄰近 ' + escapeHtml(sample.nearestStationName || "--") + '</span>' +
            '<span><strong style="color:' + sample.color + ';">AQI ' + Math.round(sample.aqi) + '</strong> (' + escapeHtml(sample.status) + ') · PM2.5 ' + pmText + '</span>';
    }

    // =========================================================
    // Search & Geolocation
    // =========================================================
    function renderStationSuggestions(keyword) {
        var suggBox = document.getElementById("search-suggestions");
        if (!keyword || state.stations.length === 0) {
            suggBox.classList.remove("open");
            suggBox.innerHTML = "";
            return;
        }

        var normalized = keyword.replace(/台/g, "臺").toLowerCase();
        var matches = state.stations.filter(function (st) {
            var full = (st.county + st.siteName).replace(/台/g, "臺").toLowerCase();
            return full.indexOf(normalized) !== -1;
        }).slice(0, 7);

        var html = "";
        for (var i = 0; i < matches.length; i++) {
            var s = matches[i];
            html +=
                '<div class="suggestion-item" data-lat="' + s.latitude + '" data-lng="' + s.longitude + '" data-name="' + escapeHtml(s.county + " " + s.siteName + "測站") + '">' +
                '<span><strong>' + escapeHtml(s.siteName) + '</strong> <span class="muted-text">(' + escapeHtml(s.county) + ')</span></span>' +
                '<span class="suggestion-badge" style="background:' + escapeHtml(s.color) + ';">AQI ' + Math.round(s.aqi) + '</span>' +
                '</div>';
        }

        html +=
            '<div class="suggestion-item" data-geocode="1" data-query="' + escapeHtml(keyword) + '">' +
            '<span>🔍 使用 Google 地圖搜尋「<strong>' + escapeHtml(keyword) + '</strong>」並推估空品</span>' +
            '</div>';

        suggBox.innerHTML = html;
        suggBox.classList.add("open");

        var items = suggBox.querySelectorAll(".suggestion-item");
        for (var j = 0; j < items.length; j++) {
            items[j].addEventListener("click", function () {
                suggBox.classList.remove("open");
                if (this.getAttribute("data-geocode") === "1") {
                    geocodeAndEstimate(this.getAttribute("data-query"));
                } else {
                    var lat = parseFloat(this.getAttribute("data-lat"));
                    var lng = parseFloat(this.getAttribute("data-lng"));
                    var name = this.getAttribute("data-name");
                    switchSidebarTab("single");
                    state.map.panTo({ lat: lat, lng: lng });
                    state.map.setZoom(12);
                    runLocalEstimate(lat, lng, name);
                }
            });
        }
    }

    function performLocationSearch(keyword) {
        if (!keyword) return;
        switchSidebarTab("single");
        var localHit = lookupLocalTaiwanPlace(keyword);
        if (localHit) {
            state.map.panTo({ lat: localHit.lat, lng: localHit.lng });
            state.map.setZoom(12);
            runLocalEstimate(localHit.lat, localHit.lng, localHit.name);
            return;
        }
        geocodeAndEstimate(keyword);
    }

    function geocodeAndEstimate(query) {
        if (!state.geocoder) return;
        hideMapAlert();
        var searchQuery = (query.indexOf("台灣") !== -1 || query.indexOf("臺灣") !== -1) ? query : "台灣 " + query;
        state.geocoder.geocode({ address: searchQuery, region: "TW" }, function (results, status) {
            if (status === "OK" && results && results[0]) {
                var loc = results[0].geometry.location;
                switchSidebarTab("single");
                state.map.panTo({ lat: loc.lat(), lng: loc.lng() });
                state.map.setZoom(13);
                runLocalEstimate(loc.lat(), loc.lng(), query);
            } else if (status === "REQUEST_DENIED") {
                showMapAlert("Geocoding API 未啟用或金鑰受限，但你仍可直接點擊地圖任意位置或點選測站清單進行無測站推估！");
            } else {
                showMapAlert("找不到「" + query + "」的座標，請嘗試輸入更完整的台灣地標或直接點擊地圖位置。");
            }
        });
    }

    function locateCurrentUser() {
        if (!navigator.geolocation) {
            showMapAlert("瀏覽器不支援 GPS 定位功能，請直接點擊地圖任意位置。");
            return;
        }
        hideMapAlert();
        navigator.geolocation.getCurrentPosition(
            function (pos) {
                var lat = pos.coords.latitude;
                var lng = pos.coords.longitude;
                state.map.panTo({ lat: lat, lng: lng });
                state.map.setZoom(13);
                if (state.activeTab === "route" && !state.originPoint) {
                    setPickedRouteEndpoint("origin", lat, lng);
                    document.getElementById("route-origin-input").value = "我目前的位置";
                    state.originPoint.name = "我目前的位置";
                } else {
                    switchSidebarTab("single");
                    runLocalEstimate(lat, lng, "我目前的位置");
                }
            },
            function () {
                showMapAlert("無法取得目前位置（可能未授予定位權限），你可以直接點擊地圖任意處進行推估。");
            },
            { enableHighAccuracy: true, timeout: 8000 }
        );
    }

    // =========================================================
    // Load Static Hourly Snapshot
    // =========================================================
    function loadStaticSnapshot(bustCache) {
        var badge = document.getElementById("data-status-badge");
        badge.textContent = "載入快照中...";
        hideMapAlert();

        var url = window.AQI_STATIC_CONFIG.dataUrl + (bustCache ? "?t=" + Date.now() : "");
        fetch(url, { cache: bustCache ? "no-store" : "default" })
            .then(function (res) {
                if (!res.ok) throw new Error("HTTP " + res.status);
                return res.json();
            })
            .then(function (data) {
                if (!data.stations || data.stations.length === 0) {
                    badge.textContent = "查無資料";
                    showMapAlert("靜態資料檔中查無測站資料，請執行 GitHub Actions 更新工作流程。");
                    return;
                }
                state.stations = data.stations;
                badge.textContent = "每小時自動同步";
                renderOverview(data);
                renderLoocv(data.validation);
                renderStationMarkers();
                if (state.canvasOverlay && state.showHeatmap) state.canvasOverlay.draw();
                if (state.lastSelectedPoint) {
                    runLocalEstimate(state.lastSelectedPoint.lat, state.lastSelectedPoint.lng, state.lastSelectedPoint.name);
                }
                if (state.routeCandidates.length > 0) {
                    recalculateExistingRoutes();
                }
            })
            .catch(function (err) {
                badge.textContent = "載入失敗";
                showMapAlert("無法讀取靜態空品資料（請透過 HTTP 伺服器或 GitHub Pages 開啟，勿直接以 file:// 開啟）：" + err.message);
            });
    }

    function renderOverview(data) {
        var count = data.stations.length;
        var sum = 0;
        var maxSt = data.stations[0];
        for (var i = 0; i < count; i++) {
            sum += data.stations[i].aqi;
            if (data.stations[i].aqi > maxSt.aqi) maxSt = data.stations[i];
        }
        var avg = Math.round((sum / count) * 10) / 10;

        document.getElementById("stat-count").textContent = count;
        var avgEl = document.getElementById("stat-avg");
        avgEl.textContent = avg;
        avgEl.style.color = window.AqiEstimator.getColor(avg);

        var maxEl = document.getElementById("stat-max");
        maxEl.textContent = Math.round(maxSt.aqi) + " (" + maxSt.siteName + ")";
        maxEl.style.color = window.AqiEstimator.getColor(maxSt.aqi);
        maxEl.style.fontSize = "14px";

        document.getElementById("stat-publish-time").textContent = data.publishTime || "--";
        document.getElementById("stat-fetched-at").textContent = data.fetchedAt ? "同步於 " + data.fetchedAt : "";
    }

    function renderLoocv(v) {
        if (!v || !v.evaluatedStations) return;
        document.getElementById("loocv-wind-mae").textContent = v.windIdwMae.toFixed(2);
        document.getElementById("loocv-wind-rmse").textContent = v.windIdwRmse.toFixed(2);
        document.getElementById("loocv-idw-mae").textContent = v.idwMae.toFixed(2);
        document.getElementById("loocv-idw-rmse").textContent = v.idwRmse.toFixed(2);
        var kMae = document.getElementById("loocv-kriging-mae");
        var kRmse = document.getElementById("loocv-kriging-rmse");
        if (kMae && v.krigingMae !== undefined) kMae.textContent = v.krigingMae.toFixed(2);
        if (kRmse && v.krigingRmse !== undefined) kRmse.textContent = v.krigingRmse.toFixed(2);

        document.getElementById("loocv-wind-box").classList.toggle("winner", v.betterMethod === "wind_idw");
        document.getElementById("loocv-idw-box").classList.toggle("winner", v.betterMethod === "idw");
        var kBox = document.getElementById("loocv-kriging-box");
        if (kBox) kBox.classList.toggle("winner", v.betterMethod === "kriging");

        var betterText = v.betterMethod === "kriging"
            ? "普通克利金法（Kriging）"
            : (v.betterMethod === "wind_idw" ? "風場加權 IDW" : "標準 IDW");
        document.getElementById("loocv-summary").textContent =
            "本次針對全台 " + v.evaluatedStations + " 個測站執行三方留一法交叉驗證，目前「" + betterText + "」平均絕對誤差（MAE）最低。";
    }

    function loadMicroSensors() {
        var url = (window.AQI_STATIC_CONFIG && window.AQI_STATIC_CONFIG.microSensorsUrl) || "./data/micro_sensors.json";
        var btn = document.getElementById("toggle-micro");
        if (btn) btn.textContent = "📡 載入中...";

        fetch(url)
            .then(function (res) {
                if (!res.ok) throw new Error("HTTP " + res.status);
                return res.json();
            })
            .then(function (data) {
                state.microSensors = (data && data.sensors) ? data.sensors : [];
                state.microLoaded = true;
                if (btn) btn.textContent = "📡 微型感測器 (" + state.microSensors.length + ")";
                renderMicroMarkers();
            })
            .catch(function (err) {
                if (btn) btn.textContent = "📡 微型感測器";
                showMapAlert("載入微型感測器資料失敗：" + err.message);
            });
    }

    function renderMicroMarkers() {
        for (var i = 0; i < state.microMarkers.length; i++) state.microMarkers[i].setMap(null);
        state.microMarkers = [];

        for (var j = 0; j < state.microSensors.length; j++) {
            (function (ms) {
                var marker = new google.maps.Marker({
                    position: { lat: ms.latitude, lng: ms.longitude },
                    map: state.showMicro ? state.map : null,
                    title: (ms.city || "") + (ms.township || "") + " 微型感測器（PM2.5 " + ms.pm25 + " μg/m³）",
                    icon: buildMicroSensorIcon(ms.color),
                    zIndex: 6
                });
                marker.addListener("click", function () {
                    var loc = (ms.city || "") + (ms.township ? (" · " + ms.township) : "");
                    var html =
                        '<div style="min-width:190px;font-family:Segoe UI,Microsoft JhengHei,sans-serif;">' +
                        '<div style="font-size:13.5px;font-weight:700;color:#0f172a;margin-bottom:4px;">📡 ' + escapeHtml(ms.name) + '</div>' +
                        '<div style="font-size:11.5px;color:#64748b;margin-bottom:6px;">' + escapeHtml(loc || "台灣微型測點") + '</div>' +
                        '<div style="margin-bottom:6px;"><span style="background:' + escapeHtml(ms.color) + ';color:#fff;font-weight:700;padding:2px 8px;border-radius:999px;">PM2.5 ' + ms.pm25 + ' μg/m³</span></div>' +
                        '<div style="font-size:11px;color:#64748b;line-height:1.5;">時間：' + escapeHtml(ms.time || "--") + '<br/>來源：民生公共物聯網（智慧城鄉微型感測器）</div>' +
                        '</div>';
                    state.infoWindow.setContent(html);
                    state.infoWindow.open(state.map, marker);
                });
                state.microMarkers.push(marker);
            })(state.microSensors[j]);
        }
    }

    function updateMicroMarkerVisibility() {
        for (var i = 0; i < state.microMarkers.length; i++) {
            state.microMarkers[i].setMap(state.showMicro ? state.map : null);
        }
    }

    function clearStationMarkers() {
        for (var i = 0; i < state.stationMarkers.length; i++) state.stationMarkers[i].setMap(null);
        for (var j = 0; j < state.windMarkers.length; j++) state.windMarkers[j].setMap(null);
        state.stationMarkers = [];
        state.windMarkers = [];
    }

    function renderStationMarkers() {
        clearStationMarkers();
        for (var i = 0; i < state.stations.length; i++) {
            (function (st) {
                var marker = new google.maps.Marker({
                    position: { lat: st.latitude, lng: st.longitude },
                    map: state.showStations ? state.map : null,
                    title: st.county + " " + st.siteName + "（AQI " + st.aqi + "）",
                    icon: buildStationMarkerIcon(st.aqi, st.color),
                    zIndex: 10
                });

                marker.addListener("click", function () {
                    if (state.activeTab === "route" && state.pickingEndpoint) {
                        var which = state.pickingEndpoint;
                        setPickedRouteEndpoint(which, st.latitude, st.longitude);
                        var stLabel = st.county + " " + st.siteName;
                        if (which === "origin") {
                            document.getElementById("route-origin-input").value = stLabel;
                            state.originPoint.name = stLabel;
                        } else {
                            document.getElementById("route-dest-input").value = stLabel;
                            state.destPoint.name = stLabel;
                        }
                        return;
                    }

                    var windInfo = st.windSpeed !== null
                        ? (escapeHtml(st.windDirectionText) + " " + st.windSpeed + " m/s")
                        : "無風場資料";

                    var html =
                        '<div style="min-width:190px;font-family:Segoe UI,Microsoft JhengHei,sans-serif;">' +
                        '<div style="font-size:15px;font-weight:700;color:#0f172a;margin-bottom:4px;">' + escapeHtml(st.county + " · " + st.siteName + "測站") + '</div>' +
                        '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">' +
                        '<span style="background:' + escapeHtml(st.color) + ';color:#fff;font-weight:700;padding:2px 9px;border-radius:999px;">AQI ' + st.aqi + '</span>' +
                        '<span style="font-weight:600;color:#334155;">' + escapeHtml(st.status) + '</span>' +
                        '</div>' +
                        '<div style="font-size:12px;color:#475569;line-height:1.6;">' +
                        'PM2.5：<strong>' + (st.pm25 !== null ? st.pm25 + " μg/m³" : "--") + '</strong><br/>' +
                        'PM10：<strong>' + (st.pm10 !== null ? st.pm10 + " μg/m³" : "--") + '</strong><br/>' +
                        '風況：' + windInfo + '<br/>' +
                        '更新：' + escapeHtml(st.publishTime) +
                        '</div></div>';

                    state.infoWindow.setContent(html);
                    state.infoWindow.open(state.map, marker);
                    if (state.activeTab === "single") {
                        runLocalEstimate(st.latitude, st.longitude, st.county + " " + st.siteName + "測站");
                    }
                });

                state.stationMarkers.push(marker);

                if (st.windSpeed !== null && st.windDirection !== null && st.windSpeed > 0.1) {
                    var windMarker = new google.maps.Marker({
                        position: { lat: st.latitude, lng: st.longitude },
                        map: state.showWind ? state.map : null,
                        icon: buildWindMarkerIcon(st.windDirection),
                        clickable: false,
                        zIndex: 15
                    });
                    state.windMarkers.push(windMarker);
                }
            })(state.stations[i]);
        }
    }

    function updateMarkerVisibility() {
        for (var i = 0; i < state.stationMarkers.length; i++) {
            state.stationMarkers[i].setMap(state.showStations ? state.map : null);
        }
        for (var j = 0; j < state.windMarkers.length; j++) {
            state.windMarkers[j].setMap(state.showWind ? state.map : null);
        }
    }

    // =========================================================
    // Single-Point Estimation Graphics & Rendering
    // =========================================================
    function clearEstimationGraphics() {
        if (state.targetMarker) {
            state.targetMarker.setMap(null);
            state.targetMarker = null;
        }
        for (var i = 0; i < state.connectionLines.length; i++) state.connectionLines[i].setMap(null);
        for (var j = 0; j < state.connectionLabels.length; j++) state.connectionLabels[j].setMap(null);
        state.connectionLines = [];
        state.connectionLabels = [];
    }

    function runLocalEstimate(lat, lng, locationName) {
        if (!state.stations.length) return;
        state.lastSelectedPoint = { lat: lat, lng: lng, name: locationName };

        var data = window.AqiEstimator.estimate(lat, lng, state.stations, state.mode, state.k, locationName, state.persona);
        if (data.error) {
            showMapAlert(data.error);
            return;
        }
        renderEstimateResult(data);
        drawEstimateOnMap(data);
    }

    function drawEstimateOnMap(data) {
        clearEstimationGraphics();
        var targetPos = { lat: data.latitude, lng: data.longitude };

        state.targetMarker = new google.maps.Marker({
            position: targetPos,
            map: state.map,
            title: data.locationName + "（AQI " + data.aqi + "）",
            icon: buildTargetMarkerIcon(data.color),
            zIndex: 50
        });

        if (!data.referenceStations || data.referenceStations.length === 0) return;

        for (var i = 0; i < data.referenceStations.length; i++) {
            var ref = data.referenceStations[i];
            if (data.isDirectStation && ref.weightPercent <= 0) continue;

            var strokeWeight = Math.max(1.5, Math.min(4.5, 1.5 + (ref.weightPercent / 25)));
            var lineColor = (ref.isUpwind && state.mode === "wind_idw") ? "#2563eb" : "#475569";

            var poly = new google.maps.Polyline({
                path: [targetPos, { lat: ref.latitude, lng: ref.longitude }],
                strokeOpacity: 0,
                strokeColor: lineColor,
                icons: [{
                    icon: {
                        path: "M 0,-1 0,1",
                        strokeOpacity: 0.85,
                        strokeWeight: strokeWeight,
                        scale: 3
                    },
                    offset: "0",
                    repeat: "14px"
                }],
                map: state.map,
                zIndex: 25
            });
            state.connectionLines.push(poly);

            if (!data.isDirectStation) {
                var midLat = (data.latitude + ref.latitude) / 2;
                var midLng = (data.longitude + ref.longitude) / 2;
                var badgeText = ref.distanceKm + "km · " + ref.weightPercent + "%";
                var labelSvg =
                    '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="22" viewBox="0 0 96 22">' +
                    '<rect x="1" y="1" width="94" height="20" rx="10" fill="#ffffff" stroke="' + lineColor + '" stroke-width="1.3" fill-opacity="0.93"/>' +
                    '<text x="48" y="14.5" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="10" font-weight="700" fill="#1e293b">' + badgeText + '</text>' +
                    '</svg>';

                var labelMarker = new google.maps.Marker({
                    position: { lat: midLat, lng: midLng },
                    map: state.map,
                    icon: {
                        url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(labelSvg),
                        scaledSize: new google.maps.Size(96, 22),
                        anchor: new google.maps.Point(48, 11)
                    },
                    clickable: false,
                    zIndex: 35
                });
                state.connectionLabels.push(labelMarker);
            }
        }
    }

    function renderEstimateResult(data) {
        document.getElementById("estimate-empty").style.display = "none";
        document.getElementById("estimate-content").style.display = "block";
        if (state.activeTab === "single") {
            document.getElementById("ref-stations-card").style.display = "block";
        }

        document.getElementById("estimate-method-tag").textContent = data.methodLabel;
        document.getElementById("est-location-name").textContent = data.locationName;
        document.getElementById("est-coords").textContent =
            "座標：" + data.latitude.toFixed(5) + ", " + data.longitude.toFixed(5) +
            "｜資料時間：" + (data.publishTime || "--");

        var typePill = document.getElementById("est-type-pill");
        if (data.isDirectStation) {
            typePill.textContent = "官方實測站";
            typePill.className = "type-pill measured";
        } else {
            typePill.textContent = "無測站推估";
            typePill.className = "type-pill estimated";
        }

        var circle = document.getElementById("est-aqi-circle");
        circle.style.background = data.color;
        circle.style.color = (data.aqi > 50 && data.aqi <= 100) ? "#1e293b" : "#ffffff";
        document.getElementById("est-aqi-val").textContent = Math.round(data.aqi);

        var statusEl = document.getElementById("est-status-text");
        statusEl.textContent = data.status;
        statusEl.style.color = data.color;

        var confTag = document.getElementById("est-confidence-tag");
        var krigErrText = (data.krigingStdError !== null && data.krigingStdError !== undefined && !data.isDirectStation)
            ? (" · 標準誤 ±" + data.krigingStdError.toFixed(1))
            : "";
        confTag.textContent = "信心等級：" + data.confidenceLevel + krigErrText;
        confTag.className = "confidence-tag " + (
            data.confidenceLevel === "實測" ? "conf-direct" :
            data.confidenceLevel === "高" ? "conf-high" :
            data.confidenceLevel === "中" ? "conf-mid" : "conf-low"
        );
        document.getElementById("est-confidence-note").textContent = data.confidenceNote;
        document.getElementById("est-health-advice").textContent = data.healthAdvice;

        var pollutants = [
            { name: "PM2.5", val: data.pm25, unit: "μg/m³", max: 75 },
            { name: "PM10", val: data.pm10, unit: "μg/m³", max: 150 },
            { name: "O₃ 臭氧", val: data.o3, unit: "ppb", max: 120 },
            { name: "NO₂", val: data.no2, unit: "ppb", max: 100 },
            { name: "SO₂", val: data.so2, unit: "ppb", max: 75 },
            { name: "CO", val: data.co, unit: "ppm", max: 9 }
        ];

        var pHtml = "";
        for (var i = 0; i < pollutants.length; i++) {
            var p = pollutants[i];
            var displayVal = p.val !== null && p.val !== undefined ? p.val : "--";
            var pct = p.val !== null && p.val !== undefined ? Math.min(100, Math.max(4, (p.val / p.max) * 100)) : 0;
            var barColor = pct < 40 ? "#16a34a" : (pct < 70 ? "#eab308" : "#f97316");

            pHtml +=
                '<div class="pollutant-card">' +
                '<div class="p-name">' + p.name + '</div>' +
                '<div class="p-val">' + displayVal + ' <span class="p-unit">' + p.unit + '</span></div>' +
                '<div class="p-bar-track"><div class="p-bar-fill" style="width:' + pct + '%;background:' + barColor + ';"></div></div>' +
                '</div>';
        }
        document.getElementById("est-pollutants").innerHTML = pHtml;

        var refListEl = document.getElementById("ref-station-list");
        var rHtml = "";
        for (var j = 0; j < data.referenceStations.length; j++) {
            var r = data.referenceStations[j];
            var stColor = window.AqiEstimator.getColor(r.aqi);
            var upwindBadge = (r.isUpwind && state.mode === "wind_idw")
                ? '<span class="upwind-tag">上風加權 ×' + r.windFactor + '</span>'
                : "";
            var windStr = r.windSpeed !== null
                ? (escapeHtml(r.windDirectionText) + " " + r.windSpeed + "m/s")
                : "無風資料";

            rHtml +=
                '<div class="ref-item" data-lat="' + r.latitude + '" data-lng="' + r.longitude + '" data-name="' + escapeHtml(r.county + " " + r.siteName + "測站") + '">' +
                '<div class="ref-top">' +
                '<div class="ref-name">' + escapeHtml(r.county + " " + r.siteName) + upwindBadge + '</div>' +
                '<span class="ref-aqi-pill" style="background:' + stColor + ';">AQI ' + Math.round(r.aqi) + '</span>' +
                '</div>' +
                '<div class="ref-meta">' +
                '<span>距離 ' + r.distanceKm + ' km · ' + windStr + '</span>' +
                '<strong>權重 ' + r.weightPercent + '%</strong>' +
                '</div>' +
                '<div class="weight-bar-track"><div class="weight-bar-fill" style="width:' + r.weightPercent + '%;"></div></div>' +
                '</div>';
        }
        refListEl.innerHTML = rHtml;

        var refCards = refListEl.querySelectorAll(".ref-item");
        for (var k = 0; k < refCards.length; k++) {
            refCards[k].addEventListener("click", function () {
                var lat = parseFloat(this.getAttribute("data-lat"));
                var lng = parseFloat(this.getAttribute("data-lng"));
                var name = this.getAttribute("data-name");
                state.map.panTo({ lat: lat, lng: lng });
                state.map.setZoom(12);
                runLocalEstimate(lat, lng, name);
            });
        }
    }

    document.addEventListener("DOMContentLoaded", function () {
        var key = window.AQI_STATIC_CONFIG && window.AQI_STATIC_CONFIG.googleMapsApiKey;
        if (!key) {
            showMapAlert("尚未設定 Google Maps API Key，請編輯 docs/js/config.js。");
            return;
        }
        var script = document.createElement("script");
        script.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(key) + "&language=zh-TW&region=TW&callback=initAqiGoogleMap";
        script.async = true;
        script.defer = true;
        script.onerror = function () {
            showMapAlert("無法載入 Google Maps JavaScript API，請確認網路連線或 API Key 設定。");
        };
        document.head.appendChild(script);
    });
})();

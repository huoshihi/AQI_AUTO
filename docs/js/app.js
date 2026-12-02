/* =========================================================
   AQI_AUTO - GitHub Pages Static App Controller
   Reads pre-fetched docs/data/stations.json (0 MOENV quota used per visitor!)
   and computes IDW / Wind-Aware IDW estimation locally in browser (<1ms).
   ========================================================= */
(function () {
    "use strict";

    var state = {
        map: null,
        geocoder: null,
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
        showStations: true,
        showHeatmap: true,
        showWind: false,
        lastSelectedPoint: null
    };

    var TAIWAN_CENTER = { lat: 23.82, lng: 120.96 };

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
        state.infoWindow = new google.maps.InfoWindow();

        state.canvasOverlay = createAqiCanvasOverlay();
        state.canvasOverlay.setMap(state.map);

        state.map.addListener("idle", function () {
            if (state.canvasOverlay && state.showHeatmap) {
                state.canvasOverlay.draw();
            }
        });

        state.map.addListener("click", function (event) {
            runLocalEstimate(event.latLng.lat(), event.latLng.lng(), null);
        });

        bindUiEvents();
        loadStaticSnapshot(false);
    };

    function bindUiEvents() {
        var btnStations = document.getElementById("toggle-stations");
        var btnHeatmap = document.getElementById("toggle-heatmap");
        var btnWind = document.getElementById("toggle-wind");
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

        btnRefresh.addEventListener("click", function () {
            loadStaticSnapshot(true);
        });

        btnLocate.addEventListener("click", locateCurrentUser);

        var modeWindBtn = document.getElementById("mode-wind-idw");
        var modeIdwBtn = document.getElementById("mode-idw");
        var kSelect = document.getElementById("k-neighbors-select");

        function switchMode(newMode) {
            state.mode = newMode;
            modeWindBtn.classList.toggle("active", newMode === "wind_idw");
            modeIdwBtn.classList.toggle("active", newMode === "idw");
            if (state.canvasOverlay && state.showHeatmap) state.canvasOverlay.draw();
            if (state.lastSelectedPoint) {
                runLocalEstimate(state.lastSelectedPoint.lat, state.lastSelectedPoint.lng, state.lastSelectedPoint.name);
            }
        }

        modeWindBtn.addEventListener("click", function () { switchMode("wind_idw"); });
        modeIdwBtn.addEventListener("click", function () { switchMode("idw"); });

        kSelect.addEventListener("change", function () {
            state.k = parseInt(kSelect.value, 10) || 4;
            if (state.lastSelectedPoint) {
                runLocalEstimate(state.lastSelectedPoint.lat, state.lastSelectedPoint.lng, state.lastSelectedPoint.name);
            }
        });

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
                    state.map.panTo({ lat: lat, lng: lng });
                    state.map.setZoom(12);
                    runLocalEstimate(lat, lng, name);
                }
            });
        }
    }

    function performLocationSearch(keyword) {
        if (!keyword) return;
        var normalized = keyword.replace(/台/g, "臺").toLowerCase();
        var exact = state.stations.find(function (st) {
            return st.siteName.replace(/台/g, "臺").toLowerCase() === normalized;
        });
        if (exact) {
            state.map.panTo({ lat: exact.latitude, lng: exact.longitude });
            state.map.setZoom(12);
            runLocalEstimate(exact.latitude, exact.longitude, exact.county + " " + exact.siteName + "測站");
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
                runLocalEstimate(lat, lng, "我目前的位置");
            },
            function () {
                showMapAlert("無法取得目前位置（可能未授予定位權限），你可以直接點擊地圖任意處進行推估。");
            },
            { enableHighAccuracy: true, timeout: 8000 }
        );
    }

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
        document.getElementById("loocv-wind-mae").textContent = v.windIdwMae.toFixed(2) + " AQI";
        document.getElementById("loocv-wind-rmse").textContent = v.windIdwRmse.toFixed(2);
        document.getElementById("loocv-idw-mae").textContent = v.idwMae.toFixed(2) + " AQI";
        document.getElementById("loocv-idw-rmse").textContent = v.idwRmse.toFixed(2);

        document.getElementById("loocv-wind-box").classList.toggle("winner", v.betterMethod === "wind_idw");
        document.getElementById("loocv-idw-box").classList.toggle("winner", v.betterMethod === "idw");

        var betterText = v.betterMethod === "wind_idw" ? "風場加權 IDW" : "標準 IDW";
        document.getElementById("loocv-summary").textContent =
            "本次針對全台 " + v.evaluatedStations + " 個測站執行留一法交叉驗證，目前「" + betterText + "」整體平均誤差（MAE）較低。";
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
                    runLocalEstimate(st.latitude, st.longitude, st.county + " " + st.siteName + "測站");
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

        var data = window.AqiEstimator.estimate(lat, lng, state.stations, state.mode, state.k, locationName);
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
        document.getElementById("ref-stations-card").style.display = "block";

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
        confTag.textContent = "信心等級：" + data.confidenceLevel;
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

    // Dynamically load Google Maps JS SDK using config.js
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

/* =========================================================
   AQI_AUTO - Interactive Route Air Quality Profile Chart
   Zero-dependency high-DPI HTML5 Canvas chart with:
   - Taiwan AQI 6-level background reference bands
   - AQI / PM2.5 metric toggle
   - Color-coded polyline segments matching map colors
   - Pointer hover / touch / click scrub synced to Google Maps
   ========================================================= */
(function (global) {
    "use strict";

    function getAqiColor(aqi) {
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
        return "#7e22ce";
    }

    function RouteProfileChart(canvas, options) {
        this.canvas = canvas;
        this.ctx = canvas.getContext("2d");
        this.options = options || {};
        this.samples = [];
        this.metric = "aqi"; // "aqi" | "pm25"
        this.activeIndex = -1;
        this.plotRect = { left: 40, top: 14, right: 14, bottom: 26, width: 100, height: 100 };

        this._bindEvents();
    }

    RouteProfileChart.prototype.setData = function (samples, metric) {
        this.samples = samples || [];
        if (metric) this.metric = metric;
        this.activeIndex = -1;
        this.render();
    };

    RouteProfileChart.prototype.setMetric = function (metric) {
        this.metric = metric === "pm25" ? "pm25" : "aqi";
        this.render();
    };

    RouteProfileChart.prototype.setActiveIndex = function (idx) {
        this.activeIndex = idx;
        this.render();
    };

    RouteProfileChart.prototype._getValue = function (sample) {
        if (!sample) return null;
        if (this.metric === "pm25") {
            return sample.pm25 !== null && sample.pm25 !== undefined ? sample.pm25 : null;
        }
        return sample.aqi !== null && sample.aqi !== undefined ? sample.aqi : null;
    };

    RouteProfileChart.prototype._getColor = function (val) {
        return this.metric === "pm25" ? getPm25Color(val) : getAqiColor(val);
    };

    RouteProfileChart.prototype._bindEvents = function () {
        var self = this;

        function handlePointer(clientX) {
            if (!self.samples || self.samples.length < 2) return;
            var rect = self.canvas.getBoundingClientRect();
            var x = clientX - rect.left;
            var p = self.plotRect;
            var clampedX = Math.max(p.left, Math.min(p.left + p.width, x));
            var ratio = p.width > 0 ? (clampedX - p.left) / p.width : 0;

            var maxDist = self.samples[self.samples.length - 1].distanceKm || 1;
            var targetDist = ratio * maxDist;

            // Find closest sample by distance
            var bestIdx = 0;
            var bestDiff = Infinity;
            for (var i = 0; i < self.samples.length; i++) {
                var diff = Math.abs(self.samples[i].distanceKm - targetDist);
                if (diff < bestDiff) {
                    bestDiff = diff;
                    bestIdx = i;
                }
            }

            if (bestIdx !== self.activeIndex) {
                self.activeIndex = bestIdx;
                self.render();
                if (typeof self.options.onHoverSample === "function") {
                    self.options.onHoverSample(self.samples[bestIdx], bestIdx);
                }
            }
        }

        this.canvas.addEventListener("mousemove", function (e) {
            handlePointer(e.clientX);
        });

        this.canvas.addEventListener("click", function (e) {
            handlePointer(e.clientX);
            if (self.activeIndex >= 0 && typeof self.options.onClickSample === "function") {
                self.options.onClickSample(self.samples[self.activeIndex], self.activeIndex);
            }
        });

        this.canvas.addEventListener("touchmove", function (e) {
            if (e.touches && e.touches.length > 0) {
                handlePointer(e.touches[0].clientX);
            }
        }, { passive: true });

        this.canvas.addEventListener("mouseleave", function () {
            if (self.activeIndex !== -1) {
                self.activeIndex = -1;
                self.render();
                if (typeof self.options.onLeave === "function") {
                    self.options.onLeave();
                }
            }
        });
    };

    RouteProfileChart.prototype.render = function () {
        var canvas = this.canvas;
        var ctx = this.ctx;
        var dpr = window.devicePixelRatio || 1;
        var cssWidth = canvas.clientWidth || 350;
        var cssHeight = canvas.clientHeight || 175;

        if (canvas.width !== Math.round(cssWidth * dpr) || canvas.height !== Math.round(cssHeight * dpr)) {
            canvas.width = Math.round(cssWidth * dpr);
            canvas.height = Math.round(cssHeight * dpr);
        }

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, cssWidth, cssHeight);

        var padL = 38;
        var padR = 14;
        var padT = 14;
        var padB = 26;
        var plotW = Math.max(40, cssWidth - padL - padR);
        var plotH = Math.max(40, cssHeight - padT - padB);
        this.plotRect = { left: padL, top: padT, right: padR, bottom: padB, width: plotW, height: plotH };

        if (!this.samples || this.samples.length < 2) {
            ctx.fillStyle = "#94a3b8";
            ctx.font = "12px Segoe UI, Microsoft JhengHei, sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("尚無路線資料", cssWidth / 2, cssHeight / 2);
            ctx.restore();
            return;
        }

        var maxDist = Math.max(0.01, this.samples[this.samples.length - 1].distanceKm || 1);
        var maxVal = this.metric === "pm25" ? 45 : 110;
        for (var i = 0; i < this.samples.length; i++) {
            var v = this._getValue(this.samples[i]);
            if (v !== null && v > maxVal) maxVal = v;
        }
        // Round Y axis max nicely
        var yMax = this.metric === "pm25"
            ? Math.ceil((maxVal * 1.18) / 10) * 10
            : Math.ceil((maxVal * 1.18) / 25) * 25;

        function xForDist(d) {
            return padL + (d / maxDist) * plotW;
        }
        function yForVal(val) {
            return padT + plotH - (Math.max(0, Math.min(yMax, val)) / yMax) * plotH;
        }

        // 1. Background AQI / PM2.5 threshold bands
        var bands = this.metric === "pm25"
            ? [
                { from: 0, to: 15.4, fill: "rgba(22, 163, 74, 0.08)" },
                { from: 15.4, to: 35.4, fill: "rgba(234, 179, 8, 0.09)" },
                { from: 35.4, to: 54.4, fill: "rgba(249, 115, 22, 0.10)" },
                { from: 54.4, to: 300, fill: "rgba(220, 38, 38, 0.10)" }
            ]
            : [
                { from: 0, to: 50, fill: "rgba(22, 163, 74, 0.08)" },
                { from: 50, to: 100, fill: "rgba(234, 179, 8, 0.09)" },
                { from: 100, to: 150, fill: "rgba(249, 115, 22, 0.10)" },
                { from: 150, to: 200, fill: "rgba(220, 38, 38, 0.10)" },
                { from: 200, to: 500, fill: "rgba(126, 34, 206, 0.10)" }
            ];

        for (var b = 0; b < bands.length; b++) {
            var band = bands[b];
            if (band.from >= yMax) continue;
            var topY = yForVal(Math.min(band.to, yMax));
            var botY = yForVal(band.from);
            ctx.fillStyle = band.fill;
            ctx.fillRect(padL, topY, plotW, Math.max(0, botY - topY));
        }

        // 2. Horizontal grid lines & Y labels
        var ySteps = 4;
        ctx.strokeStyle = "rgba(148, 163, 184, 0.3)";
        ctx.lineWidth = 1;
        ctx.fillStyle = "#64748b";
        ctx.font = "10.5px Segoe UI, Arial, sans-serif";
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";

        for (var t = 0; t <= ySteps; t++) {
            var tickVal = (yMax / ySteps) * t;
            var ty = yForVal(tickVal);
            ctx.beginPath();
            ctx.moveTo(padL, ty);
            ctx.lineTo(padL + plotW, ty);
            ctx.stroke();
            ctx.fillText(Math.round(tickVal), padL - 6, ty);
        }

        // 3. X-axis distance labels
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        var xTicks = 4;
        for (var xt = 0; xt <= xTicks; xt++) {
            var distTick = (maxDist / xTicks) * xt;
            var xx = xForDist(distTick);
            var label = xt === 0 ? "A (0km)" : (xt === xTicks ? "B (" + maxDist.toFixed(1) + "km)" : distTick.toFixed(1) + "km");
            ctx.fillText(label, Math.min(cssWidth - 28, Math.max(padL + 16, xx)), padT + plotH + 7);
        }

        // 4. Subtle gradient area fill under curve
        ctx.beginPath();
        var started = false;
        var firstX = padL;
        var lastX = padL;
        for (var a = 0; a < this.samples.length; a++) {
            var av = this._getValue(this.samples[a]);
            if (av === null) continue;
            var ax = xForDist(this.samples[a].distanceKm);
            var ay = yForVal(av);
            if (!started) {
                ctx.moveTo(ax, ay);
                firstX = ax;
                started = true;
            } else {
                ctx.lineTo(ax, ay);
            }
            lastX = ax;
        }
        if (started) {
            ctx.lineTo(lastX, padT + plotH);
            ctx.lineTo(firstX, padT + plotH);
            ctx.closePath();
            var grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
            grad.addColorStop(0, "rgba(14, 165, 233, 0.20)");
            grad.addColorStop(1, "rgba(14, 165, 233, 0.02)");
            ctx.fillStyle = grad;
            ctx.fill();
        }

        // 5. Color-coded line segments
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (var s = 0; s < this.samples.length - 1; s++) {
            var v1 = this._getValue(this.samples[s]);
            var v2 = this._getValue(this.samples[s + 1]);
            if (v1 === null || v2 === null) continue;
            var segColor = this._getColor((v1 + v2) * 0.5);
            ctx.strokeStyle = segColor;
            ctx.beginPath();
            ctx.moveTo(xForDist(this.samples[s].distanceKm), yForVal(v1));
            ctx.lineTo(xForDist(this.samples[s + 1].distanceKm), yForVal(v2));
            ctx.stroke();
        }

        // 6. Peak marker dot
        var peakIdx = 0;
        var peakVal = -1;
        for (var p = 0; p < this.samples.length; p++) {
            var pv = this._getValue(this.samples[p]);
            if (pv !== null && pv > peakVal) {
                peakVal = pv;
                peakIdx = p;
            }
        }
        if (peakVal >= 0) {
            var px = xForDist(this.samples[peakIdx].distanceKm);
            var py = yForVal(peakVal);
            ctx.beginPath();
            ctx.arc(px, py, 4, 0, Math.PI * 2);
            ctx.fillStyle = this._getColor(peakVal);
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = "#ffffff";
            ctx.stroke();
        }

        // 7. Interactive hover crosshair & highlight point
        if (this.activeIndex >= 0 && this.activeIndex < this.samples.length) {
            var active = this.samples[this.activeIndex];
            var activeVal = this._getValue(active);
            if (activeVal !== null) {
                var hx = xForDist(active.distanceKm);
                var hy = yForVal(activeVal);

                ctx.save();
                ctx.setLineDash([4, 3]);
                ctx.strokeStyle = "#0f172a";
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.moveTo(hx, padT);
                ctx.lineTo(hx, padT + plotH);
                ctx.stroke();
                ctx.restore();

                ctx.beginPath();
                ctx.arc(hx, hy, 5.5, 0, Math.PI * 2);
                ctx.fillStyle = this._getColor(activeVal);
                ctx.fill();
                ctx.lineWidth = 2;
                ctx.strokeStyle = "#0f172a";
                ctx.stroke();
            }
        }

        ctx.restore();
    };

    global.RouteProfileChart = RouteProfileChart;
})(window);

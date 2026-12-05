<div align="center">

# 🌏 AQI_AUTO — 台灣即時空氣品質視覺化與無測站空間推估系統

**結合環境部全台即時測站、Google Maps 互動視覺化與風場加權空間內插，即時推估台灣任意無測站位置的空氣品質。**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-0ea5e9?style=for-the-badge&logo=githubpages&logoColor=white)](https://huoshihi.github.io/AQI_AUTO/)
[![Hourly Data Sync](https://github.com/huoshihi/AQI_AUTO/actions/workflows/update-aqi.yml/badge.svg)](https://github.com/huoshihi/AQI_AUTO/actions/workflows/update-aqi.yml)
[![ASP.NET MVC 5](https://img.shields.io/badge/.NET%20Framework-4.7.2%20MVC%205-512BD4?style=flat-square&logo=dotnet)](https://dotnet.microsoft.com/)
[![Google Maps API](https://img.shields.io/badge/Google%20Maps-JS%20API-4285F4?style=flat-square&logo=googlemaps&logoColor=white)](https://developers.google.com/maps)
[![MOENV Open Data](https://img.shields.io/badge/Data-MOENV%20aqx__p__432-16a34a?style=flat-square)](https://data.moenv.gov.tw/)

👉 **線上體驗：[https://huoshihi.github.io/AQI_AUTO/](https://huoshihi.github.io/AQI_AUTO/)**

</div>

---

## 📖 系統簡介與動機

台灣官方環境部（MOENV）目前設有約 **84 座**空氣品質監測站，然而許多住宅區、校園、山區或鄉鎮並未設立官方測站，民眾往往只能參考距離數公里外的縣市代表站。

本系統**利用現有監測站的即時污染物與氣象風場資料，透過空間內插演算法推估無測站區域的空氣品質**，並提供可實際上線運作的即時地圖視覺化介面：

- 取代早期脆弱的網頁爬蟲，改串接**環境部官方開放資料 API（`aqx_p_432`）**。
- 導入 **Google Maps 互動地圖**、**免費前端空間色層圖**與**參考測站權重連線視覺化**。
- 實作**標準 IDW** 與 **風場加權 IDW（Wind-Aware IDW）** 雙演算法，並即時以**留一法交叉驗證（LOOCV）**評估模型誤差。
- 針對環境部每日 300 次 API 呼叫限制，設計**每小時自動同步靜態快照架構（僅 24 次／日）**，零伺服器費用即可部署於 GitHub Pages。

---

## ✨ 核心功能亮點

| 功能模組 | 說明 |
| :--- | :--- |
| **全台即時測站視覺化** | 依台灣環境部 AQI 六級標準繪製圓形數值標記，點擊可檢視 PM2.5、PM10、O₃、NO₂、SO₂、CO、風速風向與健康建議。 |
| **免費空間內插色層圖** | 以 HTML5 Canvas 疊加層在瀏覽器端即時內插繪製全台空品分佈，**不消耗付費熱力圖 API 額度**，並自動於外海漸層淡出。 |
| **任點無測站即時推估** | 點擊地圖任意位置、搜尋地標／地址或使用 GPS 定位，毫秒內算出推估 AQI 與 6 項污染物，同步輸出**信心等級（實測／高／中／低）**。 |
| **推估過程透明化** | 在地圖上繪製從目標點連向鄰近 $k$ 個參考測站的虛線並標示距離與權重百分比，右側列出各站實測值與上風加權倍率。 |
| **三演算法即時切換** | 支援即時切換 **風場加權 IDW**、**標準 IDW** 與 **普通克利金法（Ordinary Kriging）**（附估計標準誤 $\pm\sigma$），並可調整鄰近參考測站數（$k = 3 / 4 / 6$）。 |
| **個人化健康防護建議** | 支援切換 **一般民眾／過敏氣喘／長者孩童／戶外運動** 4 種身分（自動記憶於瀏覽器），並針對午後偏高 **O₃ 臭氧** 主動提示風險。 |
| **兩地路線空品與 PM2.5 吸入暴露量** | 輸入起點 A → 終點 B（支援台灣 22 縣市／84 測站／熱門地標或點擊地圖選點），以免費 **OSRM 真實路網**規劃多條替代道路，將整條路線依 AQI 六級**分段上色**、自動標註「🌿 空氣較佳」路線，並依交通方式換氣量與行程時間估算 **PM2.5 吸入暴露量（μg）與風險等級**。 |
| **免費高密度微型感測器圖層** | 串接**台灣民生公共物聯網（環境部智慧城鄉微型感測器 `EPAIoT`）**，免費免金鑰、不佔每日 300 次額度，一鍵疊加全台近 300 顆即時 PM2.5 微型測點。 |
| **互動沿途空品剖面折線圖** | 支援 **AQI / PM2.5** 曲線切換與六級色帶背景；滑鼠移過或點擊折線圖任一公里處，**同步高亮 Google Map 上對應里程位置**與鄰近測站詳情。 |
| **即時三方模型驗證（LOOCV）** | 每次更新全台測站時自動執行三方留一法交叉驗證，公開比較 **風場 IDW / 標準 IDW / 克利金法** 的 **MAE** 與 **RMSE**。 |

---

## 🧠 空間推估演算法設計

### 1. 標準反距離權重法（Standard IDW）
針對目標位置 $x$，先以 Haversine 球面公式計算與全台測站的距離 $d_i$，取最近的 $k$ 座測站進行距離平方反比加權（預設 $p = 2$；若距離最近測站 $\le 0.5\text{ km}$ 則直接採用該站官方實測值）：

$$\hat{z}(x) = \frac{\sum_{i=1}^{k} w_i \, z_i}{\sum_{i=1}^{k} w_i}, \qquad w_i = \frac{1}{\max(d_i,\; 0.05)^p}$$

### 2. 風場加權 IDW（Wind-Aware IDW）
環境部測站同時回傳即時風速 $v_i$（$\text{m/s}$）與氣象風向 $\theta_{\text{from},i}$（風吹來的方向）。污染物實際擴散方向為下風向 $\theta_{\text{blow},i} = (\theta_{\text{from},i} + 180^\circ) \bmod 360^\circ$。令 $\theta_{\text{bearing},i}$ 為測站指向目標點的方位角，則風場修正係數定義為：

$$f_{\text{wind},i} = 1 + 0.45 \cdot \min\!\left(\frac{v_i}{5},\; 1\right) \cdot \cos(\theta_{\text{bearing},i} - \theta_{\text{blow},i})$$

$$w_i^{\text{wind}} = w_i \cdot f_{\text{wind},i}$$

- 位於目標點**上風處**且具風速的測站權重提高（最高 $1.45\times$）；**下風處**測站適度衰減（最低 $0.55\times$）。
- 缺少風速或風向資料的測站自動退回 $f_{\text{wind},i} = 1$，確保計算穩定不中斷。

### 3. 普通克利金法（Ordinary Kriging）
採用球面變異函數模型（Spherical Semivariogram，$\text{nugget}=0.15\sigma^2,\; \text{range}=65\text{ km}$），求解 $(k+1)\times(k+1)$ 空間協方差線性方程組取得最佳無偏線性權重 $w_i$ 與拉格朗日乘數 $\mu$，除推估值外並可同步輸出**克利金估計標準誤（不確定性）**：

$$\sigma_K(x_0) = \sqrt{\max\!\left(0,\; \sum_{i=1}^{k} w_i \, \gamma(h_{i0}) + \mu\right)}$$

### 4. 行程 PM2.5 吸入暴露量估算
結合沿途距離加權平均 PM2.5 濃度 $C_{\text{PM2.5}}$、交通方式換氣量 $V_E$（開車含車室濾網穿透係數 $0.33\text{ m}^3/\text{hr}$、步行 $1.25\text{ m}^3/\text{hr}$、騎車 $1.80\text{ m}^3/\text{hr}$）與行駛時間 $t$：

$$\text{Dose}_{\text{PM2.5}}\;(\mu\text{g}) = C_{\text{PM2.5}} \times V_{E,\text{eff}} \times t$$

### 5. 三方留一法交叉驗證（LOOCV）
輪流將全台 $N$ 座官方測站逐一隱藏，分別以 **風場 IDW、標準 IDW、普通克利金法** 推估並比對真實觀測值，公開顯示平均絕對誤差（MAE）與均方根誤差（RMSE）。

---

## 🏗️ 系統雙軌架構

為了同時兼顧 **Visual Studio 本地 ASP.NET MVC 開發展示** 與 **GitHub Pages 免費線上部署**，且嚴格遵守環境部每日 300 次 API 上限，專案採用雙軌並存架構：

```mermaid
flowchart LR
    MOENV["台灣環境部 Open Data<br/>(aqx_p_432, 84 測站)"]

    subgraph Online["線上部署：GitHub Pages + Actions（0 伺服器費用）"]
        GHA["GitHub Actions<br/>每小時 :15 自動執行<br/>(僅 24 次/日)"]
        JSON["docs/data/stations.json<br/>靜態快照 + LOOCV 統計"]
        Pages["GitHub Pages (docs/)<br/>Google Maps + 前端 IDW 推估<br/>(訪客 0 次環境部 API 消耗)"]
    end

    subgraph Local["本機開發：Visual Studio (.NET Framework 4.7.2)"]
        MVC["ASP.NET MVC 5<br/>60 分鐘快取 + 磁碟快照<br/>+ 5 分鐘手動刷新冷卻"]
        Razor["Razor View + Google Maps"]
    end

    MOENV -->|"1 次/小時 (Secret Key)"| GHA
    GHA --> JSON
    JSON --> Pages
    MOENV -->|"60 分鐘快取"| MVC
    MVC --> Razor
```

---

## 📂 專案目錄結構

```text
AQI_AUTO/
├── .github/
│   └── workflows/
│       └── update-aqi.yml            # GitHub Actions 每小時自動抓取並更新快照
├── scripts/
│   └── fetch_moenv_aqi.py            # 零依賴 Python 3 抓取腳本 + LOOCV 驗證
├── docs/                             # GitHub Pages 靜態網站發布目錄
│   ├── index.html                    # 靜態版互動儀表板
│   ├── css/aqi-map.css               # 儀表板樣式
│   ├── js/
│   │   ├── config.js                 # 前端公開地圖設定
│   │   ├── estimator.js              # 瀏覽器端 IDW / 風場加權 IDW 推估引擎
│   │   └── app.js                    # Google Maps 視覺化與 Canvas 色層圖控制
│   └── data/
│       └── stations.json             # 最新全台 84 站即時快照（每小時自動同步）
├── AQI_AUTO.sln                      # Visual Studio 解決方案
└── AQI_AUTO/                         # ASP.NET MVC 5 (.NET Framework 4.7.2)
    ├── Controllers/
    │   ├── AirQualityController.cs   # /Stations, /Estimate, /ShowMap, /Search API
    │   └── HomeController.cs
    ├── Models/AirQualityModel.cs     # 測站、推估結果與 LOOCV 資料模型
    ├── Services/
    │   ├── MoenvAirQualityService.cs # 環境部 API 串接 + 60 分鐘快取與磁碟快照
    │   ├── AirQualityEstimator.cs    # C# 空間推估與 LOOCV 驗證核心
    │   └── AqiHelper.cs              # 台灣 AQI 六級標準與風向轉換
    ├── Views/                        # Razor 檢視頁面
    ├── Web.config                    # 掛載外部秘密設定檔與快取參數
    └── AppSettings.Secrets.example.config
```

---

## 🚀 快速開始與部署

### 方式一：GitHub Pages 自動化線上部署（推薦）

1. **設定環境部 API Key Secret**
   - 前往 Repository 的 **Settings → Secrets and variables → Actions → New repository secret**。
   - 新增 Name 為 `MOENV_API_KEY`，Value 填入你的環境部開放資料 API Key。
2. **測試自動更新工作流程**
   - 到 **Actions** 頁籤選取 **Update Taiwan MOENV AQI Snapshot (Hourly)**，點選 **Run workflow** 立即執行一次。
   - 之後排程會於每小時第 15 分自動同步最新測站快照（每天僅消耗 24 次額度）。
3. **開啟 GitHub Pages**
   - 前往 **Settings → Pages** → Source 選擇 **Deploy from a branch** → Branch 選 **`main`**、Folder 選 **`/docs`** → 按 **Save**。
4. **鎖定 Google Maps API Key（免費額度安全必做）**
   - 到 [Google Cloud Console](https://console.cloud.google.com/apis/credentials) 設定 `docs/js/config.js` 所用金鑰的限制：
     - **HTTP 參照網址限制**：僅允許 `https://<你的帳號>.github.io/*`、`http://localhost:*/*`、`https://localhost:*/*`。
     - **API 限制**：僅勾選 **Maps JavaScript API** 與 **Geocoding API**。
     - 建議同時設定每日配額上限，確保維持在免費額度內。

### 方式二：本機執行 ASP.NET MVC 5（Visual Studio）

1. 複製 `AQI_AUTO/AppSettings.Secrets.example.config` 為 `AQI_AUTO/AppSettings.Secrets.config`（該檔已由 `.gitignore` 排除，不會被提交至 Git），並填入：
   ```xml
   <appSettings>
     <add key="MoenvApiKey" value="YOUR_MOENV_API_KEY" />
     <add key="GoogleMapsApiKey" value="YOUR_GOOGLE_MAPS_API_KEY" />
   </appSettings>
   ```
2. 以 Visual Studio 開啟 `AQI_AUTO.sln`，按 **F5** 啟動 IIS Express 即可使用。

#### 後端 API 端點（ASP.NET MVC 5）

| 端點 | 方法 | 說明 |
| :--- | :---: | :--- |
| `/AirQuality/Index` | `GET` | 互動式 Google Maps 空品推估主頁 |
| `/AirQuality/Stations?forceRefresh=false` | `GET` | 回傳全台 84 站即時資料與三方 LOOCV 驗證 JSON |
| `/AirQuality/MicroSensors` | `GET` | 回傳民生公共物聯網免費高密度 PM2.5 微型感測器（60 分鐘快取） |
| `/AirQuality/Estimate?lat=25.17&lng=121.44&mode=kriging&k=4&persona=sensitive` | `GET` | 推估指定經緯度之 AQI、六項污染物、克利金標準誤與個人化健康建議 |
| `/AirQuality/EstimateRoute` | `POST` | 批次推估起點 A → 終點 B 沿途採樣點之 AQI／PM2.5 剖面與行程 PM2.5 吸入暴露量 |
| `/AirQuality/Search` | `GET` | 測站關鍵字快查頁面 |

### 方式三：本機預覽靜態版（`docs/`）

```bash
# 需透過本地 HTTP 伺服器開啟（避免瀏覽器阻擋 file:// 讀取 JSON）
python -m http.server 8080 --directory docs
```

手動觸發資料更新：

```bash
python scripts/fetch_moenv_aqi.py
```

---

## 🗺️ 開發藍圖（Roadmap）

- [x] **第一階段**：串接台灣環境部即時測站（84 站）、Google Maps 視覺化、免費前端 Canvas 空間色層圖、任點無測站即時推估（標準 IDW / 風場加權 IDW）與 LOOCV 驗證
- [x] **自動化與省額度架構**：本機 60 分鐘快取＋磁碟快照、GitHub Actions 每小時同步（24 次／日）與 GitHub Pages 靜態部署
- [x] **第二階段**：兩地間路線空品預估（免費 OSRM 真實道路多路線比較、沿途 AQI 分段上色、互動剖面折線圖與「🌿 空氣較佳」路線推薦）
- [x] **第三階段**：行程 PM2.5 吸入暴露量估算、個人敏感族群（含午後 O₃ 提醒）健康建議、**普通克利金法（Ordinary Kriging）＋三方 LOOCV 驗證**，以及**民生公共物聯網免費微型感測器圖層**
- [ ] **後續規劃**：24 小時空品時間軸回放（Time-Lapse）、常用地點／通勤路線收藏與一鍵分享連結

---

## 📚 資料來源

- **官方即時空氣品質測站**：[環境部環境資料開放平臺 — 空氣品質指標（AQI）`aqx_p_432`](https://data.moenv.gov.tw/)
- **高密度微型感測器（免費公開）**：[民生公共物聯網 — 環境部智慧城鄉空品微型感測器（`STA_AirQuality_EPAIoT`）](https://ci.taiwan.gov.tw/)
- **地圖視覺化**：[Google Maps Platform](https://developers.google.com/maps)
- **開源道路路網**：[OSRM / OpenStreetMap](https://project-osrm.org/)

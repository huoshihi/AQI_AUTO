// GitHub Pages 公開前端設定
// 安全提醒：Google Maps JavaScript API Key 屬於前端金鑰，請務必到 Google Cloud Console 設定：
// 1. 應用程式限制 -> 網站 (HTTP 參照網址)，僅允許：
//    - https://<你的GitHub帳號>.github.io/*
//    - http://localhost:*/*
// 2. API 限制 -> 僅勾選 Maps JavaScript API 與 Geocoding API
// 3. 設定每日配額上限，確保永遠在免費額度內
window.AQI_STATIC_CONFIG = {
    googleMapsApiKey: "AIzaSyCqP7M30ajlThNVeMGqBs0FtDFQML_b03o",
    dataUrl: "./data/stations.json",
    microSensorsUrl: "./data/micro_sensors.json"
};

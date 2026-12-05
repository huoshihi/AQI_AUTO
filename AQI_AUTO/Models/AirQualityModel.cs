using System;
using System.Collections.Generic;

namespace AQI_AUTO.Models
{
    public class AirQualityModel
    {
        public double AQI { get; set; }
        public double PM25 { get; set; }
        public double PM10 { get; set; }
        public double NO2 { get; set; }
        public double SO2 { get; set; }
        public double O3 { get; set; }
        public double CO { get; set; }
        public string Town { get; set; }
        public string County { get; set; }
        public string Status { get; set; }
        public string Color { get; set; }
        public string PublishTime { get; set; }
    }

    public class StationAirQuality
    {
        public string SiteId { get; set; }
        public string SiteName { get; set; }
        public string County { get; set; }
        public double Latitude { get; set; }
        public double Longitude { get; set; }
        public double Aqi { get; set; }
        public string Status { get; set; }
        public string Pollutant { get; set; }
        public string Color { get; set; }
        public string HealthAdvice { get; set; }
        public double? Pm25 { get; set; }
        public double? Pm25Avg { get; set; }
        public double? Pm10 { get; set; }
        public double? Pm10Avg { get; set; }
        public double? O3 { get; set; }
        public double? O3_8hr { get; set; }
        public double? No2 { get; set; }
        public double? So2 { get; set; }
        public double? Co { get; set; }
        public double? WindSpeed { get; set; }
        public double? WindDirection { get; set; }
        public string WindDirectionText { get; set; }
        public string PublishTime { get; set; }
    }

    public class StationContribution
    {
        public string SiteName { get; set; }
        public string County { get; set; }
        public double Latitude { get; set; }
        public double Longitude { get; set; }
        public double DistanceKm { get; set; }
        public double Aqi { get; set; }
        public double? Pm25 { get; set; }
        public double? WindSpeed { get; set; }
        public double? WindDirection { get; set; }
        public string WindDirectionText { get; set; }
        public double WindFactor { get; set; }
        public double WeightPercent { get; set; }
        public bool IsUpwind { get; set; }
    }

    public class AirQualityEstimateResult
    {
        public double Latitude { get; set; }
        public double Longitude { get; set; }
        public string LocationName { get; set; }
        public string Method { get; set; }
        public string MethodLabel { get; set; }
        public bool IsDirectStation { get; set; }
        public string DirectStationName { get; set; }
        public double NearestDistanceKm { get; set; }
        public string ConfidenceLevel { get; set; }
        public string ConfidenceNote { get; set; }
        public double Aqi { get; set; }
        public string Status { get; set; }
        public string Color { get; set; }
        public string HealthAdvice { get; set; }
        public double? Pm25 { get; set; }
        public double? Pm10 { get; set; }
        public double? O3 { get; set; }
        public double? No2 { get; set; }
        public double? So2 { get; set; }
        public double? Co { get; set; }
        public string PublishTime { get; set; }
        public List<StationContribution> ReferenceStations { get; set; }

        public AirQualityEstimateResult()
        {
            ReferenceStations = new List<StationContribution>();
        }
    }

    public class ModelComparisonMetrics
    {
        public int EvaluatedStations { get; set; }
        public double IdwMae { get; set; }
        public double IdwRmse { get; set; }
        public double WindIdwMae { get; set; }
        public double WindIdwRmse { get; set; }
        public string BetterMethod { get; set; }
    }

    public class StationsPayload
    {
        public List<StationAirQuality> Stations { get; set; }
        public int StationCount { get; set; }
        public string PublishTime { get; set; }
        public string FetchedAt { get; set; }
        public bool FromCache { get; set; }
        public ModelComparisonMetrics Validation { get; set; }
        public string ErrorMessage { get; set; }

        public StationsPayload()
        {
            Stations = new List<StationAirQuality>();
        }
    }

    public class RoutePointInput
    {
        public double Latitude { get; set; }
        public double Longitude { get; set; }
        public double DistanceFromStartKm { get; set; }
    }

    public class RouteEstimateRequest
    {
        public string OriginName { get; set; }
        public string DestinationName { get; set; }
        public string Mode { get; set; }
        public int K { get; set; }
        public double TotalDistanceKm { get; set; }
        public string DurationText { get; set; }
        public bool IsRoadRoute { get; set; }
        public List<RoutePointInput> Points { get; set; }

        public RouteEstimateRequest()
        {
            Mode = "wind_idw";
            K = 4;
            Points = new List<RoutePointInput>();
        }
    }

    public class RouteSampleEstimate
    {
        public int Index { get; set; }
        public double Latitude { get; set; }
        public double Longitude { get; set; }
        public double DistanceKm { get; set; }
        public double Aqi { get; set; }
        public double? Pm25 { get; set; }
        public double? Pm10 { get; set; }
        public double? O3 { get; set; }
        public string Status { get; set; }
        public string Color { get; set; }
        public string NearestStationName { get; set; }
        public double NearestDistanceKm { get; set; }
        public string ConfidenceLevel { get; set; }
    }

    public class RouteEstimateResult
    {
        public string OriginName { get; set; }
        public string DestinationName { get; set; }
        public string Method { get; set; }
        public string MethodLabel { get; set; }
        public double TotalDistanceKm { get; set; }
        public string DurationText { get; set; }
        public bool IsRoadRoute { get; set; }
        public int SampleCount { get; set; }
        public double AverageAqi { get; set; }
        public double MaxAqi { get; set; }
        public double MinAqi { get; set; }
        public double MaxAqiDistanceKm { get; set; }
        public double? AveragePm25 { get; set; }
        public double? MaxPm25 { get; set; }
        public string OverallStatus { get; set; }
        public string OverallColor { get; set; }
        public string ExposureAdvice { get; set; }
        public string PublishTime { get; set; }
        public List<RouteSampleEstimate> Samples { get; set; }

        public RouteEstimateResult()
        {
            Samples = new List<RouteSampleEstimate>();
        }
    }
}

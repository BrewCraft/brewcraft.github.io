import Foundation
import WidgetKit

struct TimerData: Codable {
    let id: String
    let name: String
    let startTime: Date
    let duration: TimeInterval
    let isRunning: Bool
    let remainingTime: TimeInterval
    
    var isExpired: Bool {
        remainingTime <= 0
    }
    
    var progress: Double {
        guard duration > 0 else { return 0 }
        return 1 - (remainingTime / duration)
    }
}

struct FermentationData: Codable {
    let id: String
    let name: String
    let currentTemperature: Double
    let targetTemperature: Double
    let currentGravity: Double
    let originalGravity: Double
    let status: String
    let lastUpdated: Date
    
    var temperatureDifference: Double {
        currentTemperature - targetTemperature
    }
    
    var attenuation: Double {
        guard originalGravity > 1.0 else { return 0 }
        return ((originalGravity - currentGravity) / (originalGravity - 1.0)) * 100
    }
}

struct WidgetData: Codable {
    let activeTimers: [TimerData]
    let activeFermentations: [FermentationData]
    let lastUpdated: Date
}

final class WidgetDataManager {
    static let shared = WidgetDataManager()
    
    private let appGroupIdentifier = "group.com.brewcraft.app"
    private let timerDataKey = "widget_timer_data"
    private let fermentationDataKey = "widget_fermentation_data"
    private let widgetDataKey = "widget_combined_data"
    
    private var userDefaults: UserDefaults? {
        UserDefaults(suiteName: appGroupIdentifier)
    }
    
    private init() {}
    
    func saveTimerData(_ timers: [TimerData]) {
        guard let defaults = userDefaults else { return }
        do {
            let data = try JSONEncoder().encode(timers)
            defaults.set(data, forKey: timerDataKey)
            defaults.synchronize()
            WidgetCenter.shared.reloadTimelines(ofKind: "TimerWidget")
        } catch {
            print("Failed to encode timer data: \(error)")
        }
    }
    
    func loadTimerData() -> [TimerData] {
        guard let defaults = userDefaults,
              let data = defaults.data(forKey: timerDataKey) else { return [] }
        do {
            return try JSONDecoder().decode([TimerData].self, from: data)
        } catch {
            print("Failed to decode timer data: \(error)")
            return []
        }
    }
    
    func saveFermentationData(_ fermentations: [FermentationData]) {
        guard let defaults = userDefaults else { return }
        do {
            let data = try JSONEncoder().encode(fermentations)
            defaults.set(data, forKey: fermentationDataKey)
            defaults.synchronize()
            WidgetCenter.shared.reloadTimelines(ofKind: "FermentationWidget")
        } catch {
            print("Failed to encode fermentation data: \(error)")
        }
    }
    
    func loadFermentationData() -> [FermentationData] {
        guard let defaults = userDefaults,
              let data = defaults.data(forKey: fermentationDataKey) else { return [] }
        do {
            return try JSONDecoder().decode([FermentationData].self, from: data)
        } catch {
            print("Failed to decode fermentation data: \(error)")
            return []
        }
    }
    
    func saveCombinedData(_ data: WidgetData) {
        guard let defaults = userDefaults else { return }
        do {
            let encoded = try JSONEncoder().encode(data)
            defaults.set(encoded, forKey: widgetDataKey)
            defaults.synchronize()
            WidgetCenter.shared.reloadAllTimelines()
        } catch {
            print("Failed to encode combined widget data: \(error)")
        }
    }
    
    func loadCombinedData() -> WidgetData? {
        guard let defaults = userDefaults,
              let data = defaults.data(forKey: widgetDataKey) else { return nil }
        do {
            return try JSONDecoder().decode(WidgetData.self, from: data)
        } catch {
            print("Failed to decode combined widget data: \(error)")
            return nil
        }
    }
    
    func getActiveTimer() -> TimerData? {
        let timers = loadTimerData()
        return timers.first { $0.isRunning && !$0.isExpired }
    }
    
    func getActiveFermentation() -> FermentationData? {
        let fermentations = loadFermentationData()
        return fermentations.first { $0.status == "active" || $0.status == "fermenting" }
    }
}

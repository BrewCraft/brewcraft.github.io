import WidgetKit
import SwiftUI
import Intents

struct FermentationEntry: TimelineEntry {
    let date: Date
    let fermentation: FermentationData?
    let isPlaceholder: Bool
}

struct FermentationProvider: TimelineProvider {
    typealias Entry = FermentationEntry
    
    func placeholder(in context: Context) -> FermentationEntry {
        FermentationEntry(
            date: Date(),
            fermentation: FermentationData(
                id: "placeholder",
                name: "IPA Fermentation",
                currentTemperature: 19.5,
                targetTemperature: 19.0,
                currentGravity: 1.018,
                originalGravity: 1.056,
                status: "active",
                lastUpdated: Date()
            ),
            isPlaceholder: true
        )
    }
    
    func getSnapshot(in context: Context, completion: @escaping (FermentationEntry) -> Void) {
        let fermentation = WidgetDataManager.shared.getActiveFermentation()
        let entry = FermentationEntry(date: Date(), fermentation: fermentation, isPlaceholder: false)
        completion(entry)
    }
    
    func getTimeline(in context: Context, completion: @escaping (Timeline<FermentationEntry>) -> Void) {
        let fermentation = WidgetDataManager.shared.getActiveFermentation()
        let currentDate = Date()
        
        var entries: [FermentationEntry] = []
        let updateInterval: TimeInterval = 300
        
        if let fermentation = fermentation {
            var nextDate = currentDate
            while nextDate < currentDate.addingTimeInterval(3600) {
                entries.append(FermentationEntry(date: nextDate, fermentation: fermentation, isPlaceholder: false))
                nextDate = nextDate.addingTimeInterval(updateInterval)
            }
            
            if entries.isEmpty {
                entries.append(FermentationEntry(date: currentDate, fermentation: fermentation, isPlaceholder: false))
            }
            
            let timeline = Timeline(entries: entries, policy: .atEnd)
            completion(timeline)
        } else {
            let entry = FermentationEntry(date: currentDate, fermentation: nil, isPlaceholder: false)
            let timeline = Timeline(entries: [entry], policy: .after(currentDate.addingTimeInterval(600)))
            completion(timeline)
        }
    }
}

struct FermentationWidgetEntryView: View {
    var entry: FermentationProvider.Entry
    @Environment(\.widgetFamily) var family
    
    var body: some View {
        Group {
            switch family {
            case .systemSmall:
                SmallFermentationView(entry: entry)
            case .systemMedium:
                MediumFermentationView(entry: entry)
            case .systemLarge:
                LargeFermentationView(entry: entry)
            case .accessoryCircular:
                AccessoryCircularFermentationView(entry: entry)
            case .accessoryRectangular:
                AccessoryRectangularFermentationView(entry: entry)
            case .accessoryInline:
                AccessoryInlineFermentationView(entry: entry)
            @unknown default:
                SmallFermentationView(entry: entry)
            }
        }
        .widgetBackground(Color("WidgetBackground"))
    }
}

struct SmallFermentationView: View {
    let entry: FermentationEntry
    
    var body: some View {
        VStack(spacing: 8) {
            if let fermentation = entry.fermentation {
                Text(fermentation.name)
                    .font(.caption)
                    .fontWeight(.medium)
                    .foregroundColor(.secondary)
                    .lineLimit(1)
                
                VStack(spacing: 4) {
                    HStack(alignment: .firstTextBaseline, spacing: 2) {
                        Text(String(format: "%.1f", fermentation.currentTemperature))
                            .font(.system(size: 28, weight: .bold, design: .rounded))
                            .foregroundColor(temperatureColor(fermentation))
                        Text("°C")
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                    
                    Text(statusText(fermentation))
                        .font(.caption2)
                        .foregroundColor(statusColor(fermentation))
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(statusColor(fermentation).opacity(0.2))
                        .cornerRadius(4)
                }
            } else {
                VStack(spacing: 8) {
                    Image(systemName: "drop.fill")
                        .font(.system(size: 28))
                        .foregroundColor(.secondary)
                    Text("No Active Fermentation")
                        .font(.caption)
                        .foregroundColor(.secondary)
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .padding()
    }
}

struct MediumFermentationView: View {
    let entry: FermentationEntry
    
    var body: some View {
        HStack(spacing: 16) {
            if let fermentation = entry.fermentation {
                VStack(alignment: .leading, spacing: 12) {
                    Text(fermentation.name)
                        .font(.headline)
                        .foregroundColor(.primary)
                        .lineLimit(1)
                    
                    HStack(spacing: 20) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("TEMPERATURE")
                                .font(.caption)
                                .foregroundColor(.secondary)
                            HStack(alignment: .firstTextBaseline, spacing: 2) {
                                Text(String(format: "%.1f", fermentation.currentTemperature))
                                    .font(.system(size: 32, weight: .bold, design: .rounded))
                                    .foregroundColor(temperatureColor(fermentation))
                                Text("°C")
                                    .font(.caption)
                                    .foregroundColor(.secondary)
                            }
                            Text("Target: \(String(format: "%.1f", fermentation.targetTemperature))°C")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                        
                        VStack(alignment: .leading, spacing: 4) {
                            Text("GRAVITY")
                                .font(.caption)
                                .foregroundColor(.secondary)
                            HStack(alignment: .firstTextBaseline, spacing: 2) {
                                Text(String(format: "%.3f", fermentation.currentGravity))
                                    .font(.system(size: 32, weight: .bold, design: .monospaced))
                                    .foregroundColor(.primary)
                                Text("SG")
                                    .font(.caption)
                                    .foregroundColor(.secondary)
                            }
                            Text("OG: \(String(format: "%.3f", fermentation.originalGravity))")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                    }
                    
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(statusText(fermentation))
                                .font(.subheadline)
                                .fontWeight(.medium)
                                .foregroundColor(statusColor(fermentation))
                            Spacer()
                            Text("\(Int(fermentation.attenuation))% attenuated")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                        
                        ProgressView(value: fermentation.attenuation / 100)
                            .progressViewStyle(LinearProgressViewStyle(tint: .blue))
                            .scaleEffect(y: 2)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                VStack(spacing: 12) {
                    Image(systemName: "drop.fill")
                        .font(.system(size: 40))
                        .foregroundColor(.secondary)
                    Text("No Active Fermentation")
                        .font(.headline)
                        .foregroundColor(.secondary)
                    Text("Start a fermentation batch in the app to monitor it here")
                        .font(.caption)
                        .foregroundColor(.secondary)
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .padding()
    }
}

struct LargeFermentationView: View {
    let entry: FermentationEntry
    
    var body: some View {
        VStack(spacing: 16) {
            if let fermentation = entry.fermentation {
                VStack(spacing: 8) {
                    Text(fermentation.name)
                        .font(.title2)
                        .fontWeight(.semibold)
                        .foregroundColor(.primary)
                        .multilineTextAlignment(.center)
                    
                    HStack(spacing: 24) {
                        VStack(spacing: 8) {
                            Text("CURRENT TEMP")
                                .font(.caption)
                                .foregroundColor(.secondary)
                            HStack(alignment: .firstTextBaseline, spacing: 2) {
                                Text(String(format: "%.1f", fermentation.currentTemperature))
                                    .font(.system(size: 42, weight: .bold, design: .rounded))
                                    .foregroundColor(temperatureColor(fermentation))
                                Text("°C")
                                    .font(.title3)
                                    .foregroundColor(.secondary)
                            }
                            Text("Target: \(String(format: "%.1f", fermentation.targetTemperature))°C")
                                .font(.caption)
                                .foregroundColor(.secondary)
                            
                            HStack(spacing: 4) {
                                Image(systemName: fermentation.temperatureDifference > 0 ? "arrow.up" : "arrow.down")
                                    .font(.caption)
                                Text(String(format: "%.1f°C", abs(fermentation.temperatureDifference)))
                                    .font(.caption)
                                    .fontWeight(.medium)
                            }
                            .foregroundColor(fermentation.temperatureDifference == 0 ? .green : (fermentation.temperatureDifference > 0 ? .red : .blue))
                        }
                        
                        VStack(spacing: 8) {
                            Text("CURRENT GRAVITY")
                                .font(.caption)
                                .foregroundColor(.secondary)
                            HStack(alignment: .firstTextBaseline, spacing: 2) {
                                Text(String(format: "%.3f", fermentation.currentGravity))
                                    .font(.system(size: 42, weight: .bold, design: .monospaced))
                                    .foregroundColor(.primary)
                                Text("SG")
                                    .font(.title3)
                                    .foregroundColor(.secondary)
                            }
                            Text("OG: \(String(format: "%.3f", fermentation.originalGravity))")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                    }
                    
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text("STATUS")
                                .font(.caption)
                                .foregroundColor(.secondary)
                            Spacer()
                            Text(statusText(fermentation))
                                .font(.subheadline)
                                .fontWeight(.semibold)
                                .foregroundColor(statusColor(fermentation))
                            Spacer()
                            Text("\(Int(fermentation.attenuation))% Attenuation")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                        
                        ProgressView(value: fermentation.attenuation / 100)
                            .progressViewStyle(LinearProgressViewStyle(tint: .blue))
                            .scaleEffect(y: 3)
                        
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("LAST UPDATE")
                                    .font(.caption)
                                    .foregroundColor(.secondary)
                                Text(fermentation.lastUpdated, style: .relative)
                                    .font(.caption)
                                    .foregroundColor(.primary)
                            }
                            Spacer()
                            VStack(alignment: .trailing, spacing: 2) {
                                Text("ABV EST.")
                                    .font(.caption)
                                    .foregroundColor(.secondary)
                                Text(String(format: "%.1f%%", estimateABV(og: fermentation.originalGravity, fg: fermentation.currentGravity)))
                                    .font(.caption)
                                    .fontWeight(.medium)
                                    .foregroundColor(.primary)
                            }
                        }
                    }
                }
            } else {
                VStack(spacing: 16) {
                    Image(systemName: "drop.fill")
                        .font(.system(size: 56))
                        .foregroundColor(.secondary)
                    Text("No Active Fermentation")
                        .font(.title2)
                        .foregroundColor(.secondary)
                    Text("Start a fermentation batch in the BrewCraft app to monitor temperature, gravity, and progress here")
                        .font(.body)
                        .foregroundColor(.secondary)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .padding()
    }
}

struct AccessoryCircularFermentationView: View {
    let entry: FermentationEntry
    
    var body: some View {
        if let fermentation = entry.fermentation {
            ZStack {
                Circle()
                    .stroke(Color.secondary.opacity(0.3), lineWidth: 4)
                Circle()
                    .trim(from: 0, to: fermentation.attenuation / 100)
                    .stroke(Color.blue, style: StrokeStyle(lineWidth: 4, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                VStack {
                    Text(String(format: "%.1f°C", fermentation.currentTemperature))
                        .font(.system(.caption, design: .rounded))
                        .fontWeight(.bold)
                    Text("\(Int(fermentation.attenuation))%")
                        .font(.system(.caption2))
                        .foregroundColor(.secondary)
                }
            }
        } else {
            Image(systemName: "drop.fill")
                .font(.title)
        }
    }
}

struct AccessoryRectangularFermentationView: View {
    let entry: FermentationEntry
    
    var body: some View {
        if let fermentation = entry.fermentation {
            VStack(alignment: .leading, spacing: 4) {
                Text(fermentation.name)
                    .font(.caption)
                    .fontWeight(.medium)
                    .foregroundColor(.secondary)
                    .lineLimit(1)
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Temp")
                            .font(.caption2)
                            .foregroundColor(.secondary)
                        Text(String(format: "%.1f°C", fermentation.currentTemperature))
                            .font(.system(.title3, design: .rounded))
                            .fontWeight(.bold)
                            .foregroundColor(temperatureColor(fermentation))
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Gravity")
                            .font(.caption2)
                            .foregroundColor(.secondary)
                        Text(String(format: "%.3f", fermentation.currentGravity))
                            .font(.system(.title3, design: .monospaced))
                            .fontWeight(.bold)
                    }
                }
                ProgressView(value: fermentation.attenuation / 100)
                    .progressViewStyle(LinearProgressViewStyle(tint: .blue))
            }
        } else {
            VStack(alignment: .leading) {
                Text("No Active Fermentation")
                    .font(.caption)
                    .foregroundColor(.secondary)
            }
        }
    }
}

struct AccessoryInlineFermentationView: View {
    let entry: FermentationEntry
    
    var body: some View {
        if let fermentation = entry.fermentation {
            Label("\(fermentation.name): \(String(format: "%.1f°C", fermentation.currentTemperature)), \(String(format: "%.3f", fermentation.currentGravity)) SG", systemImage: "drop.fill")
                .foregroundColor(.primary)
        } else {
            Label("No Active Fermentation", systemImage: "drop.fill")
                .foregroundColor(.secondary)
        }
    }
}

func temperatureColor(_ fermentation: FermentationData) -> Color {
    let diff = abs(fermentation.temperatureDifference)
    if diff <= 0.5 {
        return .green
    } else if diff <= 1.5 {
        return .orange
    } else {
        return .red
    }
}

func statusColor(_ fermentation: FermentationData) -> Color {
    switch fermentation.status.lowercased() {
    case "active", "fermenting":
        return .blue
    case "completed", "done", "finished":
        return .green
    case "paused", "stalled":
        return .orange
    default:
        return .gray
    }
}

func statusText(_ fermentation: FermentationData) -> String {
    switch fermentation.status.lowercased() {
    case "active", "fermenting":
        return "Fermenting"
    case "completed", "done", "finished":
        return "Completed"
    case "paused", "stalled":
        return "Paused"
    default:
        return fermentation.status.capitalized
    }
}

func estimateABV(og: Double, fg: Double) -> Double {
    return (og - fg) * 131.25
}

@main
struct FermentationWidget: Widget {
    let kind: String = "FermentationWidget"
    
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: FermentationProvider()) { entry in
            FermentationWidgetEntryView(entry: entry)
        }
        .configurationDisplayName("Fermentation Monitor")
        .description("Shows fermentation temperature, gravity, and progress")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline])
        .contentMarginsDisabled()
    }
}

struct FermentationWidget_Previews: PreviewProvider {
    static var previews: some View {
        Group {
            FermentationWidgetEntryView(entry: FermentationEntry(
                date: Date(),
                fermentation: FermentationData(
                    id: "preview",
                    name: "NEIPA Fermentation",
                    currentTemperature: 19.2,
                    targetTemperature: 19.0,
                    currentGravity: 1.018,
                    originalGravity: 1.056,
                    status: "active",
                    lastUpdated: Date().addingTimeInterval(-300)
                ),
                isPlaceholder: false
            ))
            .previewContext(WidgetPreviewContext(family: .systemSmall))
            
            FermentationWidgetEntryView(entry: FermentationEntry(
                date: Date(),
                fermentation: FermentationData(
                    id: "preview",
                    name: "Stout Fermentation",
                    currentTemperature: 18.5,
                    targetTemperature: 18.0,
                    currentGravity: 1.022,
                    originalGravity: 1.065,
                    status: "active",
                    lastUpdated: Date().addingTimeInterval(-600)
                ),
                isPlaceholder: false
            ))
            .previewContext(WidgetPreviewContext(family: .systemMedium))
            
            FermentationWidgetEntryView(entry: FermentationEntry(
                date: Date(),
                fermentation: nil,
                isPlaceholder: false
            ))
            .previewContext(WidgetPreviewContext(family: .systemLarge))
        }
    }
}

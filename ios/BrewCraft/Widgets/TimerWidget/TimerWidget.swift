import WidgetKit
import SwiftUI
import Intents

struct TimerEntry: TimelineEntry {
    let date: Date
    let timer: TimerData?
    let isPlaceholder: Bool
}

struct TimerProvider: TimelineProvider {
    typealias Entry = TimerEntry
    
    func placeholder(in context: Context) -> TimerEntry {
        TimerEntry(
            date: Date(),
            timer: TimerData(
                id: "placeholder",
                name: "Mash Timer",
                startTime: Date().addingTimeInterval(-300),
                duration: 3600,
                isRunning: true,
                remainingTime: 3300
            ),
            isPlaceholder: true
        )
    }
    
    func getSnapshot(in context: Context, completion: @escaping (TimerEntry) -> Void) {
        let timer = WidgetDataManager.shared.getActiveTimer()
        let entry = TimerEntry(date: Date(), timer: timer, isPlaceholder: false)
        completion(entry)
    }
    
    func getTimeline(in context: Context, completion: @escaping (Timeline<TimerEntry>) -> Void) {
        let timer = WidgetDataManager.shared.getActiveTimer()
        let currentDate = Date()
        
        var entries: [TimerEntry] = []
        
        if let timer = timer, timer.isRunning && !timer.isExpired {
            let updateInterval: TimeInterval = 60
            let endDate = currentDate.addingTimeInterval(timer.remainingTime)
            
            var nextDate = currentDate
            while nextDate < endDate && nextDate < currentDate.addingTimeInterval(3600) {
                let remaining = max(0, timer.remainingTime - nextDate.timeIntervalSince(currentDate))
                let updatedTimer = TimerData(
                    id: timer.id,
                    name: timer.name,
                    startTime: timer.startTime,
                    duration: timer.duration,
                    isRunning: timer.isRunning,
                    remainingTime: remaining
                )
                entries.append(TimerEntry(date: nextDate, timer: updatedTimer, isPlaceholder: false))
                nextDate = nextDate.addingTimeInterval(updateInterval)
            }
            
            if entries.isEmpty {
                entries.append(TimerEntry(date: currentDate, timer: timer, isPlaceholder: false))
            }
            
            let timeline = Timeline(entries: entries, policy: .atEnd)
            completion(timeline)
        } else {
            let entry = TimerEntry(date: currentDate, timer: nil, isPlaceholder: false)
            let timeline = Timeline(entries: [entry], policy: .after(currentDate.addingTimeInterval(300)))
            completion(timeline)
        }
    }
}

struct TimerWidgetEntryView: View {
    var entry: TimerProvider.Entry
    @Environment(\.widgetFamily) var family
    
    var body: some View {
        Group {
            switch family {
            case .systemSmall:
                SmallTimerView(entry: entry)
            case .systemMedium:
                MediumTimerView(entry: entry)
            case .systemLarge:
                LargeTimerView(entry: entry)
            case .accessoryCircular:
                AccessoryCircularTimerView(entry: entry)
            case .accessoryRectangular:
                AccessoryRectangularTimerView(entry: entry)
            case .accessoryInline:
                AccessoryInlineTimerView(entry: entry)
            @unknown default:
                SmallTimerView(entry: entry)
            }
        }
        .widgetBackground(Color("WidgetBackground"))
    }
}

struct SmallTimerView: View {
    let entry: TimerEntry
    
    var body: some View {
        VStack(spacing: 8) {
            if let timer = entry.timer {
                Text(timer.name)
                    .font(.caption)
                    .fontWeight(.medium)
                    .foregroundColor(.secondary)
                    .lineLimit(1)
                
                Text(formatTime(timer.remainingTime))
                    .font(.system(size: 36, weight: .bold, design: .monospaced))
                    .foregroundColor(timer.isExpired ? .red : .primary)
                    .minimumScaleFactor(0.5)
                    .lineLimit(1)
                
                ProgressView(value: timer.progress)
                    .progressViewStyle(LinearProgressViewStyle(tint: timer.isExpired ? .red : .blue))
                    .scaleEffect(y: 2)
            } else {
                VStack(spacing: 8) {
                    Image(systemName: "timer")
                        .font(.system(size: 28))
                        .foregroundColor(.secondary)
                    Text("No Active Timer")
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

struct MediumTimerView: View {
    let entry: TimerEntry
    
    var body: some View {
        HStack(spacing: 16) {
            if let timer = entry.timer {
                VStack(alignment: .leading, spacing: 8) {
                    Text(timer.name)
                        .font(.headline)
                        .foregroundColor(.primary)
                        .lineLimit(1)
                    
                    Text(formatTime(timer.remainingTime))
                        .font(.system(size: 42, weight: .bold, design: .monospaced))
                        .foregroundColor(timer.isExpired ? .red : .primary)
                        .minimumScaleFactor(0.5)
                    
                    ProgressView(value: timer.progress)
                        .progressViewStyle(LinearProgressViewStyle(tint: timer.isExpired ? .red : .blue))
                        .scaleEffect(y: 3)
                    
                    HStack {
                        Label("Started", systemImage: "play.circle")
                            .font(.caption)
                            .foregroundColor(.secondary)
                        Spacer()
                        Label(formatTime(timer.duration - timer.remainingTime), systemImage: "clock.arrow.circlepath")
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                VStack(spacing: 12) {
                    Image(systemName: "timer")
                        .font(.system(size: 40))
                        .foregroundColor(.secondary)
                    Text("No Active Timer")
                        .font(.headline)
                        .foregroundColor(.secondary)
                    Text("Start a timer in the app to see it here")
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

struct LargeTimerView: View {
    let entry: TimerEntry
    
    var body: some View {
        VStack(spacing: 16) {
            if let timer = entry.timer {
                VStack(spacing: 12) {
                    Text(timer.name)
                        .font(.title2)
                        .fontWeight(.semibold)
                        .foregroundColor(.primary)
                        .multilineTextAlignment(.center)
                    
                    Text(formatTime(timer.remainingTime))
                        .font(.system(size: 64, weight: .bold, design: .monospaced))
                        .foregroundColor(timer.isExpired ? .red : .primary)
                        .minimumScaleFactor(0.5)
                    
                    ProgressView(value: timer.progress)
                        .progressViewStyle(LinearProgressViewStyle(tint: timer.isExpired ? .red : .blue))
                        .scaleEffect(y: 4)
                    
                    HStack(spacing: 24) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("ELAPSED")
                                .font(.caption)
                                .foregroundColor(.secondary)
                            Text(formatTime(timer.duration - timer.remainingTime))
                                .font(.system(.body, design: .monospaced))
                                .foregroundColor(.primary)
                        }
                        
                        VStack(alignment: .leading, spacing: 4) {
                            Text("TOTAL")
                                .font(.caption)
                                .foregroundColor(.secondary)
                            Text(formatTime(timer.duration))
                                .font(.system(.body, design: .monospaced))
                                .foregroundColor(.primary)
                        }
                        
                        VStack(alignment: .leading, spacing: 4) {
                            Text("REMAINING")
                                .font(.caption)
                                .foregroundColor(.secondary)
                            Text(formatTime(timer.remainingTime))
                                .font(.system(.body, design: .monospaced))
                                .foregroundColor(timer.isExpired ? .red : .primary)
                        }
                    }
                    .frame(maxWidth: .infinity)
                }
            } else {
                VStack(spacing: 16) {
                    Image(systemName: "timer")
                        .font(.system(size: 56))
                        .foregroundColor(.secondary)
                    Text("No Active Timer")
                        .font(.title2)
                        .foregroundColor(.secondary)
                    Text("Start a timer in the BrewCraft app to see the countdown here")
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

struct AccessoryCircularTimerView: View {
    let entry: TimerEntry
    
    var body: some View {
        if let timer = entry.timer {
            ZStack {
                Circle()
                    .stroke(Color.secondary.opacity(0.3), lineWidth: 4)
                Circle()
                    .trim(from: 0, to: timer.progress)
                    .stroke(timer.isExpired ? Color.red : Color.blue, style: StrokeStyle(lineWidth: 4, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                VStack {
                    Text(formatTimeShort(timer.remainingTime))
                        .font(.system(.caption, design: .monospaced))
                        .fontWeight(.bold)
                    Text(timer.name)
                        .font(.system(.caption2))
                        .foregroundColor(.secondary)
                        .lineLimit(1)
                }
            }
        } else {
            Image(systemName: "timer")
                .font(.title)
        }
    }
}

struct AccessoryRectangularTimerView: View {
    let entry: TimerEntry
    
    var body: some View {
        if let timer = entry.timer {
            VStack(alignment: .leading, spacing: 4) {
                Text(timer.name)
                    .font(.caption)
                    .fontWeight(.medium)
                    .foregroundColor(.secondary)
                    .lineLimit(1)
                Text(formatTime(timer.remainingTime))
                    .font(.system(.title3, design: .monospaced))
                    .fontWeight(.bold)
                    .foregroundColor(timer.isExpired ? .red : .primary)
                ProgressView(value: timer.progress)
                    .progressViewStyle(LinearProgressViewStyle(tint: timer.isExpired ? .red : .blue))
            }
        } else {
            VStack(alignment: .leading) {
                Text("No Active Timer")
                    .font(.caption)
                    .foregroundColor(.secondary)
            }
        }
    }
}

struct AccessoryInlineTimerView: View {
    let entry: TimerEntry
    
    var body: some View {
        if let timer = entry.timer {
            Label("\(timer.name): \(formatTimeShort(timer.remainingTime))", systemImage: timer.isExpired ? "timer.badge.exclamationmark" : "timer")
                .foregroundColor(timer.isExpired ? .red : .primary)
        } else {
            Label("No Active Timer", systemImage: "timer")
                .foregroundColor(.secondary)
        }
    }
}

func formatTime(_ interval: TimeInterval) -> String {
    let hours = Int(interval) / 3600
    let minutes = (Int(interval) % 3600) / 60
    let seconds = Int(interval) % 60
    
    if hours > 0 {
        return String(format: "%d:%02d:%02d", hours, minutes, seconds)
    } else {
        return String(format: "%d:%02d", minutes, seconds)
    }
}

func formatTimeShort(_ interval: TimeInterval) -> String {
    let hours = Int(interval) / 3600
    let minutes = (Int(interval) % 3600) / 60
    let seconds = Int(interval) % 60
    
    if hours > 0 {
        return String(format: "%dh %dm", hours, minutes)
    } else if minutes > 0 {
        return String(format: "%dm %ds", minutes, seconds)
    } else {
        return String(format: "%ds", seconds)
    }
}

@main
struct TimerWidget: Widget {
    let kind: String = "TimerWidget"
    
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: TimerProvider()) { entry in
            TimerWidgetEntryView(entry: entry)
        }
        .configurationDisplayName("Brew Timer")
        .description("Shows active brewing timer countdown")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline])
        .contentMarginsDisabled()
    }
}

struct TimerWidget_Previews: PreviewProvider {
    static var previews: some View {
        Group {
            TimerWidgetEntryView(entry: TimerEntry(
                date: Date(),
                timer: TimerData(
                    id: "preview",
                    name: "Mash Timer",
                    startTime: Date().addingTimeInterval(-600),
                    duration: 3600,
                    isRunning: true,
                    remainingTime: 3000
                ),
                isPlaceholder: false
            ))
            .previewContext(WidgetPreviewContext(family: .systemSmall))
            
            TimerWidgetEntryView(entry: TimerEntry(
                date: Date(),
                timer: TimerData(
                    id: "preview",
                    name: "Boil Timer",
                    startTime: Date().addingTimeInterval(-1800),
                    duration: 3600,
                    isRunning: true,
                    remainingTime: 1800
                ),
                isPlaceholder: false
            ))
            .previewContext(WidgetPreviewContext(family: .systemMedium))
            
            TimerWidgetEntryView(entry: TimerEntry(
                date: Date(),
                timer: nil,
                isPlaceholder: false
            ))
            .previewContext(WidgetPreviewContext(family: .systemLarge))
        }
    }
}

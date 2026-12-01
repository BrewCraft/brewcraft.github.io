package com.brewcraft.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.widget.RemoteViews
import com.brewcraft.app.R

class TimerWidgetProvider : AppWidgetProvider() {

    companion object {
        private const val PREFS_NAME = "brewcraft_timer_widget"
        private const val KEY_TIMER_NAME = "timer_name"
        private const val KEY_TIMER_DURATION = "timer_duration"
        private const val KEY_TIMER_REMAINING = "timer_remaining"
        private const val KEY_TIMER_RUNNING = "timer_running"
        private const val KEY_TIMER_START_TIME = "timer_start_time"
        private const val KEY_TIMER_PAUSED = "timer_paused"

        const val ACTION_START_PAUSE = "com.brewcraft.app.widget.ACTION_START_PAUSE"
        const val ACTION_RESET = "com.brewcraft.app.widget.ACTION_RESET"
        const val ACTION_TICK = "com.brewcraft.app.widget.ACTION_TICK"
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        for (appWidgetId in appWidgetIds) {
            updateWidget(context, appWidgetManager, appWidgetId)
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        val appWidgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)

        when (action) {
            ACTION_START_PAUSE -> {
                if (appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
                    toggleTimer(context, appWidgetId)
                }
            }
            ACTION_RESET -> {
                if (appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
                    resetTimer(context, appWidgetId)
                }
            }
            ACTION_TICK -> {
                val appWidgetManager = AppWidgetManager.getInstance(context)
                val componentName = ComponentName(context, TimerWidgetProvider::class.java)
                val ids = appWidgetManager.getAppWidgetIds(componentName)
                for (id in ids) {
                    updateWidget(context, appWidgetManager, id)
                }
            }
        }
        super.onReceive(context, intent)
    }

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        startTickService(context)
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        stopTickService(context)
    }

    private fun updateWidget(context: Context, appWidgetManager: AppWidgetManager, appWidgetId: Int) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val timerName = prefs.getString(KEY_TIMER_NAME, context.getString(R.string.timer_widget_default_name)) ?: ""
        val duration = prefs.getLong(KEY_TIMER_DURATION, 0)
        var remaining = prefs.getLong(KEY_TIMER_REMAINING, duration)
        val isRunning = prefs.getBoolean(KEY_TIMER_RUNNING, false)
        val isPaused = prefs.getBoolean(KEY_TIMER_PAUSED, false)
        val startTime = prefs.getLong(KEY_TIMER_START_TIME, 0)

        if (isRunning && !isPaused && startTime > 0) {
            val elapsed = System.currentTimeMillis() - startTime
            remaining = max(0, remaining - elapsed)
            if (remaining <= 0) {
                remaining = 0
                prefs.edit()
                    .putBoolean(KEY_TIMER_RUNNING, false)
                    .putLong(KEY_TIMER_REMAINING, 0)
                    .apply()
            }
        }

        val views = RemoteViews(context.packageName, R.layout.timer_widget_layout)
        views.setTextViewText(R.id.tv_timer_name, timerName)
        views.setTextViewText(R.id.tv_countdown, formatDuration(remaining))

        val statusText = when {
            !isRunning && duration > 0 && remaining == 0 -> context.getString(R.string.timer_widget_status_completed)
            isRunning && !isPaused -> context.getString(R.string.timer_widget_status_running)
            isPaused -> context.getString(R.string.timer_widget_status_paused)
            else -> context.getString(R.string.timer_widget_status_idle)
        }
        views.setTextViewText(R.id.tv_status, statusText)

        val buttonText = when {
            isRunning && !isPaused -> context.getString(R.string.timer_widget_btn_pause)
            isPaused -> context.getString(R.string.timer_widget_btn_resume)
            remaining <= 0 && duration > 0 -> context.getString(R.string.timer_widget_btn_reset)
            else -> context.getString(R.string.timer_widget_btn_start)
        }
        views.setTextViewText(R.id.btn_start_pause, buttonText)

        val startPauseIntent = Intent(context, TimerWidgetProvider::class.java).apply {
            action = ACTION_START_PAUSE
            putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
        }
        val startPausePendingIntent = PendingIntent.getBroadcast(
            context, appWidgetId, startPauseIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        views.setOnClickPendingIntent(R.id.btn_start_pause, startPausePendingIntent)

        appWidgetManager.updateAppWidget(appWidgetId, views)
    }

    private fun toggleTimer(context: Context, appWidgetId: Int) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val isRunning = prefs.getBoolean(KEY_TIMER_RUNNING, false)
        val isPaused = prefs.getBoolean(KEY_TIMER_PAUSED, false)
        val duration = prefs.getLong(KEY_TIMER_DURATION, 0)
        var remaining = prefs.getLong(KEY_TIMER_REMAINING, duration)

        val editor = prefs.edit()

        if (!isRunning && remaining <= 0 && duration > 0) {
            remaining = duration
            editor.putLong(KEY_TIMER_REMAINING, remaining)
        }

        if (isRunning && !isPaused) {
            val startTime = prefs.getLong(KEY_TIMER_START_TIME, 0)
            val elapsed = System.currentTimeMillis() - startTime
            remaining = max(0, remaining - elapsed)
            editor
                .putLong(KEY_TIMER_REMAINING, remaining)
                .putBoolean(KEY_TIMER_RUNNING, true)
                .putBoolean(KEY_TIMER_PAUSED, true)
                .putLong(KEY_TIMER_START_TIME, 0)
        } else if (isPaused) {
            editor
                .putBoolean(KEY_TIMER_RUNNING, true)
                .putBoolean(KEY_TIMER_PAUSED, false)
                .putLong(KEY_TIMER_START_TIME, System.currentTimeMillis())
        } else {
            editor
                .putBoolean(KEY_TIMER_RUNNING, true)
                .putBoolean(KEY_TIMER_PAUSED, false)
                .putLong(KEY_TIMER_START_TIME, System.currentTimeMillis())
        }
        editor.apply()

        val appWidgetManager = AppWidgetManager.getInstance(context)
        updateWidget(context, appWidgetManager, appWidgetId)
    }

    private fun resetTimer(context: Context, appWidgetId: Int) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val duration = prefs.getLong(KEY_TIMER_DURATION, 0)

        prefs.edit()
            .putLong(KEY_TIMER_REMAINING, duration)
            .putBoolean(KEY_TIMER_RUNNING, false)
            .putBoolean(KEY_TIMER_PAUSED, false)
            .putLong(KEY_TIMER_START_TIME, 0)
            .apply()

        val appWidgetManager = AppWidgetManager.getInstance(context)
        updateWidget(context, appWidgetManager, appWidgetId)
    }

    private fun startTickService(context: Context) {
        val intent = Intent(context, TimerWidgetProvider::class.java).apply {
            action = ACTION_TICK
        }
        val pendingIntent = PendingIntent.getBroadcast(
            context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as android.app.AlarmManager
        alarmManager.setRepeating(
            android.app.AlarmManager.RTC,
            System.currentTimeMillis() + 1000,
            1000,
            pendingIntent
        )
    }

    private fun stopTickService(context: Context) {
        val intent = Intent(context, TimerWidgetProvider::class.java).apply {
            action = ACTION_TICK
        }
        val pendingIntent = PendingIntent.getBroadcast(
            context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as android.app.AlarmManager
        alarmManager.cancel(pendingIntent)
    }

    private fun formatDuration(millis: Long): String {
        val totalSeconds = millis / 1000
        val hours = totalSeconds / 3600
        val minutes = (totalSeconds % 3600) / 60
        val seconds = totalSeconds % 60
        return if (hours > 0) {
            String.format("%02d:%02d:%02d", hours, minutes, seconds)
        } else {
            String.format("%02d:%02d", minutes, seconds)
        }
    }

    companion object {
        fun updateTimerFromWebApp(context: Context, name: String, durationMillis: Long) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit()
                .putString(KEY_TIMER_NAME, name)
                .putLong(KEY_TIMER_DURATION, durationMillis)
                .putLong(KEY_TIMER_REMAINING, durationMillis)
                .putBoolean(KEY_TIMER_RUNNING, false)
                .putBoolean(KEY_TIMER_PAUSED, false)
                .putLong(KEY_TIMER_START_TIME, 0)
                .apply()

            val appWidgetManager = AppWidgetManager.getInstance(context)
            val componentName = ComponentName(context, TimerWidgetProvider::class.java)
            val ids = appWidgetManager.getAppWidgetIds(componentName)
            for (id in ids) {
                updateWidget(context, appWidgetManager, id)
            }
        }

        private fun updateWidget(context: Context, appWidgetManager: AppWidgetManager, appWidgetId: Int) {
            TimerWidgetProvider().updateWidget(context, appWidgetManager, appWidgetId)
        }
    }
}

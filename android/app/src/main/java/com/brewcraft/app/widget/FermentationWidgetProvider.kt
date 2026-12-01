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

class FermentationWidgetProvider : AppWidgetProvider() {

    companion object {
        private const val PREFS_NAME = "brewcraft_fermentation_widget"
        private const val KEY_BATCH_ID = "batch_id"
        private const val KEY_BATCH_NAME = "batch_name"
        private const val KEY_CURRENT_GRAVITY = "current_gravity"
        private const val KEY_CURRENT_TEMP = "current_temp"
        private const val KEY_TEMP_UNIT = "temp_unit"
        private const val KEY_FERMENTATION_STATUS = "fermentation_status"
        private const val KEY_LAST_READING_TIME = "last_reading_time"
        private const val KEY_TREND = "trend"
        private const val KEY_ALERT_ACTIVE = "alert_active"
        private const val KEY_ALERT_MESSAGE = "alert_message"

        const val ACTION_REFRESH = "com.brewcraft.app.widget.ACTION_REFRESH"
        const val ACTION_SELECT_BATCH = "com.brewcraft.app.widget.ACTION_SELECT_BATCH"

        private const val STATUS_ACTIVE = "active"
        private const val STATUS_COMPLETED = "completed"
        private const val STATUS_STALLED = "stalled"
        private const val TREND_UP = "up"
        private const val TREND_DOWN = "down"
        private const val TREND_STABLE = "stable"
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        for (appWidgetId in appWidgetIds) {
            updateWidget(context, appWidgetManager, appWidgetId)
        }
        schedulePeriodicUpdate(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        val appWidgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)

        when (action) {
            ACTION_REFRESH -> {
                val appWidgetManager = AppWidgetManager.getInstance(context)
                val componentName = ComponentName(context, FermentationWidgetProvider::class.java)
                val ids = appWidgetManager.getAppWidgetIds(componentName)
                for (id in ids) {
                    updateWidget(context, appWidgetManager, id)
                }
            }
            ACTION_SELECT_BATCH -> {
                if (appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
                    val batchId = intent.getStringExtra("batch_id") ?: ""
                    val batchName = intent.getStringExtra("batch_name") ?: ""
                    selectBatch(context, appWidgetId, batchId, batchName)
                }
            }
        }
        super.onReceive(context, intent)
    }

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        schedulePeriodicUpdate(context)
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        cancelPeriodicUpdate(context)
    }

    private fun updateWidget(context: Context, appWidgetManager: AppWidgetManager, appWidgetId: Int) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val batchName = prefs.getString(KEY_BATCH_NAME, context.getString(R.string.fermentation_widget_default_batch)) ?: ""
        val currentGravity = prefs.getFloat(KEY_CURRENT_GRAVITY, 1.000f)
        val currentTemp = prefs.getFloat(KEY_CURRENT_TEMP, 0.0f)
        val tempUnit = prefs.getString(KEY_TEMP_UNIT, "C") ?: "C"
        val fermentationStatus = prefs.getString(KEY_FERMENTATION_STATUS, STATUS_ACTIVE) ?: STATUS_ACTIVE
        val lastReadingTime = prefs.getLong(KEY_LAST_READING_TIME, 0)
        val trend = prefs.getString(KEY_TREND, TREND_STABLE) ?: TREND_STABLE
        val alertActive = prefs.getBoolean(KEY_ALERT_ACTIVE, false)
        val alertMessage = prefs.getString(KEY_ALERT_MESSAGE, "") ?: ""

        val views = RemoteViews(context.packageName, R.layout.fermentation_widget_layout)

        views.setTextViewText(R.id.tv_batch_name, batchName)
        views.setTextViewText(R.id.tv_current_gravity, String.format("%.3f", currentGravity))
        views.setTextViewText(R.id.tv_current_temp, String.format("%.1f", currentTemp))
        views.setTextViewText(R.id.tv_temp_unit, tempUnit)

        val statusText = when (fermentationStatus) {
            STATUS_COMPLETED -> context.getString(R.string.fermentation_widget_status_completed)
            STATUS_STALLED -> context.getString(R.string.fermentation_widget_status_stalled)
            else -> context.getString(R.string.fermentation_widget_status_active)
        }
        views.setTextViewText(R.id.tv_fermentation_status, statusText)

        val statusColor = when (fermentationStatus) {
            STATUS_COMPLETED -> 0xFF4CAF50.toInt()
            STATUS_STALLED -> 0xFFF44336.toInt()
            else -> 0xFF4CAF50.toInt()
        }
        views.setTextColor(R.id.tv_fermentation_status, statusColor)

        val timeSinceReading = if (lastReadingTime > 0) {
            formatTimeSince(context, System.currentTimeMillis() - lastReadingTime)
        } else {
            context.getString(R.string.fermentation_widget_no_readings)
        }
        views.setTextViewText(R.id.tv_time_since_reading, timeSinceReading)

        val trendRes = when (trend) {
            TREND_UP -> R.drawable.ic_trend_up
            TREND_DOWN -> R.drawable.ic_trend_down
            else -> R.drawable.ic_trend_stable
        }
        val trendDesc = when (trend) {
            TREND_UP -> context.getString(R.string.fermentation_widget_trend_up)
            TREND_DOWN -> context.getString(R.string.fermentation_widget_trend_down)
            else -> context.getString(R.string.fermentation_widget_trend_stable)
        }
        views.setImageViewResource(R.id.iv_trend_indicator, trendRes)
        views.setContentDescription(R.id.iv_trend_indicator, trendDesc)

        if (alertActive && alertMessage.isNotEmpty()) {
            views.setViewVisibility(R.id.iv_alert_indicator, android.view.View.VISIBLE)
            views.setImageViewResource(R.id.iv_alert_indicator, R.drawable.ic_alert_active)
            views.setContentDescription(R.id.iv_alert_indicator, context.getString(R.string.fermentation_widget_alert_desc, alertMessage))
        } else {
            views.setViewVisibility(R.id.iv_alert_indicator, android.view.View.GONE)
        }

        val refreshIntent = Intent(context, FermentationWidgetProvider::class.java).apply {
            action = ACTION_REFRESH
            putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
        }
        val refreshPendingIntent = PendingIntent.getBroadcast(
            context, appWidgetId, refreshIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        views.setOnClickPendingIntent(R.id.tv_batch_name, refreshPendingIntent)

        appWidgetManager.updateAppWidget(appWidgetId, views)
    }

    private fun selectBatch(context: Context, appWidgetId: Int, batchId: String, batchName: String) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putString(KEY_BATCH_ID, batchId)
            .putString(KEY_BATCH_NAME, batchName)
            .putFloat(KEY_CURRENT_GRAVITY, 1.000f)
            .putFloat(KEY_CURRENT_TEMP, 0.0f)
            .putString(KEY_TEMP_UNIT, "C")
            .putString(KEY_FERMENTATION_STATUS, STATUS_ACTIVE)
            .putLong(KEY_LAST_READING_TIME, 0)
            .putString(KEY_TREND, TREND_STABLE)
            .putBoolean(KEY_ALERT_ACTIVE, false)
            .putString(KEY_ALERT_MESSAGE, "")
            .apply()

        val appWidgetManager = AppWidgetManager.getInstance(context)
        updateWidget(context, appWidgetManager, appWidgetId)
    }

    private fun schedulePeriodicUpdate(context: Context) {
        val intent = Intent(context, FermentationWidgetProvider::class.java).apply {
            action = ACTION_REFRESH
        }
        val pendingIntent = PendingIntent.getBroadcast(
            context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as android.app.AlarmManager
        alarmManager.setInexactRepeating(
            android.app.AlarmManager.RTC,
            System.currentTimeMillis() + 300000,
            300000,
            pendingIntent
        )
    }

    private fun cancelPeriodicUpdate(context: Context) {
        val intent = Intent(context, FermentationWidgetProvider::class.java).apply {
            action = ACTION_REFRESH
        }
        val pendingIntent = PendingIntent.getBroadcast(
            context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as android.app.AlarmManager
        alarmManager.cancel(pendingIntent)
    }

    private fun formatTimeSince(context: Context, millis: Long): String {
        val seconds = millis / 1000
        return when {
            seconds < 60 -> context.getString(R.string.fermentation_widget_just_now)
            seconds < 3600 -> context.getString(R.string.fermentation_widget_minutes_ago, seconds / 60)
            seconds < 86400 -> context.getString(R.string.fermentation_widget_hours_ago, seconds / 3600)
            else -> context.getString(R.string.fermentation_widget_days_ago, seconds / 86400)
        }
    }

    companion object {
        fun updateFermentationData(
            context: Context,
            batchId: String,
            batchName: String,
            gravity: Float,
            temp: Float,
            tempUnit: String,
            status: String,
            lastReadingTime: Long,
            trend: String,
            alertActive: Boolean,
            alertMessage: String
        ) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val currentBatchId = prefs.getString(KEY_BATCH_ID, "")

            if (currentBatchId != batchId) {
                return
            }

            prefs.edit()
                .putFloat(KEY_CURRENT_GRAVITY, gravity)
                .putFloat(KEY_CURRENT_TEMP, temp)
                .putString(KEY_TEMP_UNIT, tempUnit)
                .putString(KEY_FERMENTATION_STATUS, status)
                .putLong(KEY_LAST_READING_TIME, lastReadingTime)
                .putString(KEY_TREND, trend)
                .putBoolean(KEY_ALERT_ACTIVE, alertActive)
                .putString(KEY_ALERT_MESSAGE, alertMessage)
                .apply()

            val appWidgetManager = AppWidgetManager.getInstance(context)
            val componentName = ComponentName(context, FermentationWidgetProvider::class.java)
            val ids = appWidgetManager.getAppWidgetIds(componentName)
            for (id in ids) {
                FermentationWidgetProvider().updateWidget(context, appWidgetManager, id)
            }
        }

        private fun updateWidget(context: Context, appWidgetManager: AppWidgetManager, appWidgetId: Int) {
            FermentationWidgetProvider().updateWidget(context, appWidgetManager, appWidgetId)
        }
    }
}

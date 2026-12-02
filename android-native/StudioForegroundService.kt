package com.ducbasnap.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder

/**
 * Keeps the embedded HTTP, WebSocket, and Camera FTP server alive on Samsung A73
 * when clients are scanning QR codes or while shooting in the field.
 */
class StudioForegroundService : Service() {
    companion object {
        private const val CHANNEL_ID = "ducba_studio_channel"
        private const val NOTIF_ID = 1001

        @Volatile
        var studioServer: LocalStudioServer? = null
            private set

        fun ensureStarted(context: Context): LocalStudioServer {
            val existing = studioServer
            if (existing != null) return existing
            synchronized(this) {
                val again = studioServer
                if (again != null) return again
                val srv = LocalStudioServer(context.applicationContext)
                srv.startAll()
                studioServer = srv
                return srv
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        ensureStarted(this)
        startForegroundCompat()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureStarted(this)
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startForegroundCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java)
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Đức Bà Snap Studio Server",
                NotificationManager.IMPORTANCE_LOW,
            )
            nm?.createNotificationChannel(channel)
        }

        val openIntent = Intent(this, MainActivity::class.java)
        val piFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        val pi = PendingIntent.getActivity(this, 0, openIntent, piFlags)

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        val notif = builder
            .setContentTitle("Đức Bà Snap đang chạy")
            .setContentText("FTP Camera (2121) & QR Khách (3456) sẵn sàng")
            .setSmallIcon(android.R.drawable.ic_menu_camera)
            .setContentIntent(pi)
            .setOngoing(true)
            .build()

        startForeground(NOTIF_ID, notif)
    }
}

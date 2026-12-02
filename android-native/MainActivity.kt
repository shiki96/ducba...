package com.ducbasnap.app

import android.content.Intent
import android.os.Build
import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        // Start embedded HTTP/WebSocket/FTP server before WebView loads http://127.0.0.1:3456
        StudioForegroundService.ensureStarted(applicationContext)
        val svcIntent = Intent(this, StudioForegroundService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(svcIntent)
        } else {
            startService(svcIntent)
        }

        registerPlugin(CameraMtpPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}

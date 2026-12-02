package com.ducbasnap.app

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.mtp.MtpConstants
import android.mtp.MtpDevice
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/**
 * Native Android USB-C OTG / PTP-MTP Camera Tether Plugin for Samsung Galaxy A73.
 * Connects directly to Sony, Canon, Fujifilm, and Nikon cameras over USB-C OTG,
 * watches for newly captured JPEG photos, and pushes them into LocalStudioServer.
 */
@CapacitorPlugin(name = "CameraMtp")
class CameraMtpPlugin : Plugin() {
    companion object {
        private const val ACTION_USB_PERMISSION = "com.ducbasnap.app.USB_PERMISSION"
    }

    private val executor = Executors.newSingleThreadScheduledExecutor()
    private var pollTask: ScheduledFuture<*>? = null
    private var mtpDevice: MtpDevice? = null
    private val seenHandles = HashSet<Int>()

    private val usbReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (ACTION_USB_PERMISSION == intent.action) {
                val device: UsbDevice? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(UsbManager.EXTRA_DEVICE)
                }
                val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
                if (granted && device != null) {
                    openMtpAndPoll(device)
                    notifyListeners("usbCameraStatus", JSObject().put("connected", true).put("device", device.productName ?: "USB Camera"))
                } else {
                    notifyListeners("usbCameraStatus", JSObject().put("connected", false).put("error", "Từ chối quyền truy cập USB"))
                }
            }
        }
    }

    override fun load() {
        val filter = IntentFilter(ACTION_USB_PERMISSION)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(usbReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            context.registerReceiver(usbReceiver, filter)
        }
    }

    override fun handleOnDestroy() {
        try {
            context.unregisterReceiver(usbReceiver)
        } catch (_: Throwable) {
        }
        stopPolling()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun startUsbCameraWatch(call: PluginCall) {
        val usbManager = context.getSystemService(Context.USB_SERVICE) as UsbManager
        val cameraDevice = usbManager.deviceList.values.firstOrNull { dev ->
            dev.deviceClass == UsbConstants.USB_CLASS_STILL_IMAGE || (0 until dev.interfaceCount).any {
                dev.getInterface(it).interfaceClass == UsbConstants.USB_CLASS_STILL_IMAGE
            }
        }

        if (cameraDevice == null) {
            call.reject("Chưa tìm thấy máy ảnh qua cáp USB-C OTG. Hãy bật chế độ PTP/MTP trên máy ảnh.")
            return
        }

        if (usbManager.hasPermission(cameraDevice)) {
            openMtpAndPoll(cameraDevice)
            call.resolve(JSObject().put("connected", true).put("device", cameraDevice.productName ?: "USB Camera"))
        } else {
            val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
            val pi = PendingIntent.getBroadcast(context, 0, Intent(ACTION_USB_PERMISSION), flags)
            usbManager.requestPermission(cameraDevice, pi)
            call.resolve(JSObject().put("pendingPermission", true))
        }
    }

    @PluginMethod
    fun stopUsbCameraWatch(call: PluginCall) {
        stopPolling()
        call.resolve(JSObject().put("stopped", true))
    }

    private fun stopPolling() {
        pollTask?.cancel(true)
        pollTask = null
        try {
            mtpDevice?.close()
        } catch (_: Throwable) {
        }
        mtpDevice = null
        seenHandles.clear()
    }

    private fun openMtpAndPoll(device: UsbDevice) {
        val usbManager = context.getSystemService(Context.USB_SERVICE) as UsbManager
        val conn = usbManager.openDevice(device) ?: return
        val mtp = MtpDevice(device)
        if (!mtp.open(conn)) {
            conn.close()
            return
        }
        stopPolling()
        mtpDevice = mtp

        mtp.storageIds?.forEach { storageId ->
            mtp.getObjectHandles(storageId, MtpConstants.FORMAT_EXIF_JPEG, 0)?.forEach {
                seenHandles.add(it)
            }
        }

        pollTask = executor.scheduleWithFixedDelay({
            try {
                val activeMtp = mtpDevice ?: return@scheduleWithFixedDelay
                val storageIds = activeMtp.storageIds ?: return@scheduleWithFixedDelay
                for (storageId in storageIds) {
                    val handles = activeMtp.getObjectHandles(storageId, MtpConstants.FORMAT_EXIF_JPEG, 0) ?: continue
                    for (handle in handles) {
                        if (seenHandles.contains(handle)) continue
                        seenHandles.add(handle)
                        val info = activeMtp.getObjectInfo(handle) ?: continue
                        val outDir = File(context.cacheDir, "mtp_incoming").apply { mkdirs() }
                        val safeName = (info.name ?: "USB_${System.currentTimeMillis()}.jpg").replace(Regex("[^a-zA-Z0-9._-]"), "_")
                        val outFile = File(outDir, "${System.currentTimeMillis()}_$safeName")
                        if (activeMtp.importFile(handle, outFile.absolutePath)) {
                            StudioForegroundService.studioServer?.registerExternalRawFile(outFile, "usb")
                            notifyListeners(
                                "usbPhotoImported",
                                JSObject().put("path", outFile.absolutePath).put("name", safeName),
                            )
                        }
                    }
                }
            } catch (_: Throwable) {
            }
        }, 400, 1200, TimeUnit.MILLISECONDS)
    }
}

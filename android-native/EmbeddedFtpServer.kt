package com.ducbasnap.app

import java.io.BufferedReader
import java.io.File
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.io.PrintWriter
import java.net.Inet4Address
import java.net.ServerSocket
import java.net.Socket
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Pure Kotlin embedded FTP server (port 2121) running inside the Android APK.
 * Allows Sony, Canon, Fujifilm, and Nikon cameras connected to Samsung A73's Hotspot
 * to transfer JPEGs directly into the active session.
 */
class EmbeddedFtpServer(
    private val port: Int = 2121,
    private val getTargetDir: () -> File,
    private val onPhotoReceived: (File) -> Unit,
) {
    private val running = AtomicBoolean(false)
    private var serverSocket: ServerSocket? = null
    private val executor = Executors.newCachedThreadPool()
    @Volatile
    var activePort: Int = port
        private set

    fun start() {
        if (!running.compareAndSet(false, true)) return
        executor.execute {
            try {
                val ss = ServerSocket(port)
                serverSocket = ss
                activePort = ss.localPort
                while (running.get()) {
                    val client = ss.accept()
                    executor.execute { handleControl(client) }
                }
            } catch (_: Throwable) {
                running.set(false)
            }
        }
    }

    fun stop() {
        running.set(false)
        try {
            serverSocket?.close()
        } catch (_: Throwable) {
        }
        serverSocket = null
    }

    private fun handleControl(socket: Socket) {
        var pasvServer: ServerSocket? = null
        var activeHost: String? = null
        var activeDataPort = -1
        var cwd = "/"

        fun closeData() {
            try {
                pasvServer?.close()
            } catch (_: Throwable) {
            }
            pasvServer = null
            activeHost = null
            activeDataPort = -1
        }

        fun openDataSocket(): Socket? {
            pasvServer?.let { ss ->
                ss.soTimeout = 15000
                return ss.accept()
            }
            val host = activeHost
            if (host != null && activeDataPort > 0) {
                return Socket(host, activeDataPort)
            }
            return null
        }

        try {
            val reader = BufferedReader(InputStreamReader(socket.getInputStream(), Charsets.UTF_8))
            val writer = PrintWriter(OutputStreamWriter(socket.getOutputStream(), Charsets.UTF_8), true)

            fun send(line: String) {
                writer.print("$line\r\n")
                writer.flush()
            }

            send("220 DucBaSnap Android Camera FTP Ready")

            while (running.get()) {
                val rawLine = reader.readLine() ?: break
                val trimmed = rawLine.trim()
                if (trimmed.isEmpty()) continue
                val spaceIdx = trimmed.indexOf(' ')
                val cmd = (if (spaceIdx == -1) trimmed else trimmed.substring(0, spaceIdx)).uppercase(Locale.US)
                val arg = if (spaceIdx == -1) "" else trimmed.substring(spaceIdx + 1).trim()

                when (cmd) {
                    "USER" -> send("331 User OK, password optional")
                    "PASS" -> send("230 Camera logged in")
                    "SYST" -> send("215 UNIX Type: L8")
                    "FEAT" -> {
                        writer.print("211-Features:\r\n UTF8\r\n PASV\r\n EPSV\r\n SIZE\r\n211 End\r\n")
                        writer.flush()
                    }
                    "OPTS", "TYPE", "MODE", "STRU", "NOOP" -> send("200 OK")
                    "PWD", "XPWD" -> send("257 \"$cwd\" is current directory")
                    "CWD", "XCWD" -> {
                        cwd = if (arg.startsWith("/")) arg else "$cwd/$arg"
                        send("250 Directory changed")
                    }
                    "CDUP" -> {
                        cwd = "/"
                        send("250 Directory changed")
                    }
                    "MKD", "XMKD" -> send("257 \"$arg\" created")
                    "SIZE" -> send("550 File not found")
                    "PASV" -> {
                        closeData()
                        val ss = ServerSocket(0)
                        pasvServer = ss
                        val localAddr = socket.localAddress
                        val ipv4 = if (localAddr is Inet4Address) localAddr.hostAddress else "127.0.0.1"
                        val parts = (ipv4 ?: "127.0.0.1").split(".")
                        val p1 = (ss.localPort shr 8) and 0xff
                        val p2 = ss.localPort and 0xff
                        send("227 Entering Passive Mode (${parts.joinToString(",")},$p1,$p2)")
                    }
                    "EPSV" -> {
                        closeData()
                        val ss = ServerSocket(0)
                        pasvServer = ss
                        send("229 Entering Extended Passive Mode (|||${ss.localPort}|)")
                    }
                    "PORT" -> {
                        closeData()
                        val nums = arg.split(",").mapNotNull { it.toIntOrNull() }
                        if (nums.size == 6) {
                            activeHost = "${nums[0]}.${nums[1]}.${nums[2]}.${nums[3]}"
                            activeDataPort = (nums[4] shl 8) + nums[5]
                            send("200 PORT command successful")
                        } else {
                            send("501 Syntax error in PORT")
                        }
                    }
                    "LIST", "NLST" -> {
                        send("150 Opening data connection")
                        try {
                            openDataSocket()?.use { }
                            send("226 Transfer complete")
                        } catch (_: Throwable) {
                            send("425 Can not open data connection")
                        } finally {
                            closeData()
                        }
                    }
                    "STOR", "APPE" -> {
                        val baseName = File(arg.replace("\\", "/")).name.ifBlank { "CAM_${System.currentTimeMillis()}.jpg" }
                        val safeBase = baseName.replace(Regex("[^a-zA-Z0-9._-]"), "_")
                        val targetDir = getTargetDir().apply { mkdirs() }
                        val uniqueName = "${System.currentTimeMillis()}_$safeBase"
                        val tempFile = File(targetDir, ".tmp_$uniqueName")
                        val finalFile = File(targetDir, uniqueName)

                        send("150 Opening binary mode data connection")
                        try {
                            val dataSock = openDataSocket()
                            if (dataSock == null) {
                                send("425 Can not open data connection")
                            } else {
                                dataSock.use { ds ->
                                    ds.getInputStream().use { input ->
                                        FileOutputStream(tempFile).use { output ->
                                            input.copyTo(output, bufferSize = 32768)
                                        }
                                    }
                                }
                                if (tempFile.renameTo(finalFile)) {
                                    send("226 Transfer complete")
                                    val ext = finalFile.extension.lowercase(Locale.US)
                                    if (ext in setOf("jpg", "jpeg", "png", "webp")) {
                                        onPhotoReceived(finalFile)
                                    }
                                } else {
                                    send("451 Could not save file")
                                }
                            }
                        } catch (_: Throwable) {
                            tempFile.delete()
                            send("426 Connection closed; transfer aborted")
                        } finally {
                            closeData()
                        }
                    }
                    "QUIT" -> {
                        send("221 Goodbye")
                        break
                    }
                    else -> send("502 Command $cmd not implemented")
                }
            }
        } catch (_: Throwable) {
        } finally {
            closeData()
            try {
                socket.close()
            } catch (_: Throwable) {
            }
        }
    }
}

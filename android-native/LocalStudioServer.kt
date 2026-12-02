package com.ducbasnap.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.util.Base64
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import fi.iki.elonen.NanoHTTPD
import fi.iki.elonen.NanoWSD
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.SecureRandom
import java.util.Locale
import java.util.concurrent.CopyOnWriteArraySet
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * Embedded HTTP + WebSocket + ZIP + QR server running inside the Android APK.
 * Serves both the local WebView (http://127.0.0.1:3456) and client phones
 * over Samsung A73's Wi-Fi Hotspot (http://192.168.x.x:3456).
 */
class LocalStudioServer(
    private val context: Context,
    val httpPort: Int = 3456,
    ftpPort: Int = 2121,
) : NanoWSD(httpPort) {

    private val dataDir = File(context.filesDir, "ducba_data").apply { mkdirs() }
    private val sessionsFile = File(dataDir, "sessions.json")
    private val presetsFile = File(dataDir, "custom-presets.json")
    private val incomingDir = File(dataDir, "incoming").apply { mkdirs() }

    private val lock = Any()
    private val wsClients = CopyOnWriteArraySet<StudioWebSocket>()
    private val random = SecureRandom()

    private var activeSessionId = "ducba-live"
    private val sessions = LinkedHashMap<String, JSONObject>()
    private var wifiConfig = JSONObject()
        .put("ssid", "")
        .put("password", "")
        .put("security", "WPA")
    private var customPresets = JSONArray()

    val ftpServer = EmbeddedFtpServer(
        port = ftpPort,
        getTargetDir = { ensureSessionDirs(activeSessionId).first },
        onPhotoReceived = { file -> registerExternalRawFile(file, "ftp") },
    )

    init {
        loadState()
    }

    fun startAll() {
        start(SOCKET_READ_TIMEOUT, false)
        ftpServer.start()
    }

    fun stopAll() {
        ftpServer.stop()
        stop()
    }

    fun registerExternalRawFile(file: File, source: String) {
        val photoObj: JSONObject
        val sid: String
        synchronized(lock) {
            sid = activeSessionId
            val (rawDir, _) = ensureSessionDirs(sid)
            val targetFile = if (file.parentFile?.absolutePath == rawDir.absolutePath) {
                file
            } else {
                val safeName = "${System.currentTimeMillis()}_${file.name.replace(Regex("[^a-zA-Z0-9._-]"), "_")}"
                File(rawDir, safeName).also { dest ->
                    file.copyTo(dest, overwrite = true)
                }
            }
            photoObj = addRawPhotoLocked(sid, targetFile.name, source)
            saveSessionsLocked()
        }
        broadcast("photo:raw", JSONObject().put("sessionId", sid).put("photo", photoObj))
    }

    private fun loadState() {
        synchronized(lock) {
            if (sessionsFile.exists()) {
                try {
                    val root = JSONObject(sessionsFile.readText(Charsets.UTF_8))
                    activeSessionId = root.optString("activeSessionId", "ducba-live")
                    root.optJSONObject("wifiConfig")?.let { wifiConfig = it }
                    val sessMap = root.optJSONObject("sessions")
                    if (sessMap != null) {
                        val keys = sessMap.keys()
                        while (keys.hasNext()) {
                            val k = keys.next()
                            sessions[k] = sessMap.getJSONObject(k)
                        }
                    }
                } catch (_: Throwable) {
                }
            }
            if (!sessions.containsKey(activeSessionId)) {
                val initial = JSONObject()
                    .put("id", activeSessionId)
                    .put("name", "Nhà Thờ Đức Bà - Phiên chính")
                    .put("createdAt", System.currentTimeMillis())
                    .put("clientDone", false)
                    .put("photos", JSONArray())
                sessions[activeSessionId] = initial
                ensureSessionDirs(activeSessionId)
                saveSessionsLocked()
            } else {
                ensureSessionDirs(activeSessionId)
            }

            if (presetsFile.exists()) {
                try {
                    customPresets = JSONArray(presetsFile.readText(Charsets.UTF_8))
                } catch (_: Throwable) {
                    customPresets = JSONArray()
                }
            }
        }
    }

    private fun saveSessionsLocked() {
        val sessObj = JSONObject()
        for ((k, v) in sessions) {
            sessObj.put(k, v)
        }
        val root = JSONObject()
            .put("activeSessionId", activeSessionId)
            .put("wifiConfig", wifiConfig)
            .put("sessions", sessObj)
        sessionsFile.writeText(root.toString(2), Charsets.UTF_8)
    }

    private fun ensureSessionDirs(sessionId: String): Pair<File, File> {
        val base = File(File(dataDir, "sessions"), File(sessionId).name)
        val raw = File(base, "raw").apply { mkdirs() }
        val edited = File(base, "edited").apply { mkdirs() }
        return raw to edited
    }

    private fun randomHex(bytes: Int): String {
        val buf = ByteArray(bytes)
        random.nextBytes(buf)
        return buf.joinToString("") { "%02x".format(it) }
    }

    private fun addRawPhotoLocked(sessionId: String, filename: String, source: String): JSONObject {
        val session = sessions[sessionId] ?: error("Session not found")
        val id = randomHex(6)
        val encodedName = URLEncoder.encode(filename, "UTF-8").replace("+", "%20")
        val photo = JSONObject()
            .put("id", id)
            .put("filename", filename)
            .put("rawUrl", "/media/$sessionId/raw/$encodedName")
            .put("editedUrl", JSONObject.NULL)
            .put("editedFilename", JSONObject.NULL)
            .put("published", false)
            .put("hearted", false)
            .put("heartedAt", JSONObject.NULL)
            .put("presetId", JSONObject.NULL)
            .put("editParams", JSONObject.NULL)
            .put("source", source)
            .put("createdAt", System.currentTimeMillis())

        val oldArr = session.optJSONArray("photos") ?: JSONArray()
        val nextArr = JSONArray()
        nextArr.put(photo)
        for (i in 0 until oldArr.length()) {
            nextArr.put(oldArr.get(i))
        }
        session.put("photos", nextArr)
        return photo
    }

    private fun findPhotoLocked(session: JSONObject, photoId: String): Pair<Int, JSONObject>? {
        val arr = session.optJSONArray("photos") ?: return null
        for (i in 0 until arr.length()) {
            val item = arr.getJSONObject(i)
            if (item.optString("id") == photoId) return i to item
        }
        return null
    }

    private fun broadcast(event: String, payload: JSONObject) {
        val text = JSONObject().put("event", event).put("payload", payload).toString()
        for (client in wsClients) {
            try {
                if (client.isOpen) {
                    client.send(text)
                }
            } catch (_: Throwable) {
                wsClients.remove(client)
            }
        }
    }

    override fun openWebSocket(handshake: IHTTPSession): WebSocket {
        return StudioWebSocket(handshake)
    }

    inner class StudioWebSocket(handshake: IHTTPSession) : WebSocket(handshake) {
        override fun onOpen() {
            wsClients.add(this)
        }

        override fun onClose(code: WebSocketFrame.CloseCode?, reason: String?, initiatedByRemote: Boolean) {
            wsClients.remove(this)
        }

        override fun onMessage(message: WebSocketFrame?) {}
        override fun onPong(pong: WebSocketFrame?) {}
        override fun onException(exception: IOException?) {
            wsClients.remove(this)
        }
    }

    override fun serveHttp(session: IHTTPSession): Response {
        val uri = session.uri ?: "/"
        val method = session.method

        if (method == Method.OPTIONS) {
            return withCors(newFixedLengthResponse(Response.Status.OK, "text/plain", ""))
        }

        try {
            // Media serving: /media/:sessionId/:kind/:filename
            if (uri.startsWith("/media/")) {
                return handleMedia(uri)
            }

            // API routing
            if (uri == "/api/health" && method == Method.GET) {
                return handleHealth()
            }
            if (uri == "/api/sessions" && method == Method.GET) {
                return handleListSessions()
            }
            if (uri == "/api/sessions" && method == Method.POST) {
                return handleCreateSession(session)
            }
            if (uri == "/api/wifi-config" && method == Method.POST) {
                return handleUpdateWifi(session)
            }
            if (uri == "/api/presets" && method == Method.GET) {
                synchronized(lock) {
                    return jsonResponse(Response.Status.OK, JSONObject().put("presets", customPresets))
                }
            }
            if (uri == "/api/presets" && method == Method.POST) {
                return handleSavePreset(session)
            }
            if (uri.startsWith("/api/presets/") && method == Method.DELETE) {
                val presetId = decodeSegment(uri.removePrefix("/api/presets/"))
                synchronized(lock) {
                    val next = JSONArray()
                    for (i in 0 until customPresets.length()) {
                        val p = customPresets.getJSONObject(i)
                        if (p.optString("id") != presetId) next.put(p)
                    }
                    customPresets = next
                    presetsFile.writeText(customPresets.toString(2), Charsets.UTF_8)
                    return jsonResponse(Response.Status.OK, JSONObject().put("presets", customPresets))
                }
            }

            if (uri.startsWith("/api/sessions/")) {
                val parts = uri.removePrefix("/api/sessions/").split("/").map { decodeSegment(it) }
                val sessionId = parts.getOrNull(0) ?: ""
                if (parts.size == 1 && method == Method.GET) {
                    synchronized(lock) {
                        val s = sessions[sessionId] ?: return jsonError(Response.Status.NOT_FOUND, "Session not found")
                        return jsonResponse(Response.Status.OK, s)
                    }
                }
                if (parts.size == 2 && parts[1] == "activate" && method == Method.POST) {
                    val activated: JSONObject
                    synchronized(lock) {
                        activated = sessions[sessionId] ?: return jsonError(Response.Status.NOT_FOUND, "Session not found")
                        activeSessionId = sessionId
                        saveSessionsLocked()
                    }
                    broadcast("session:changed", JSONObject().put("activeSessionId", sessionId).put("session", activated))
                    return jsonResponse(Response.Status.OK, activated)
                }
                if (parts.size == 2 && parts[1] == "upload-raw" && method == Method.POST) {
                    return handleUploadRaw(session, sessionId)
                }
                if (parts.size == 2 && parts[1] == "done" && method == Method.POST) {
                    return handleClientDone(session, sessionId)
                }
                if (parts.size == 2 && parts[1] == "qr" && method == Method.GET) {
                    return handleQr(session, sessionId)
                }
                if (parts.size == 2 && parts[1] == "download-zip" && method == Method.GET) {
                    return handleDownloadZip(session, sessionId)
                }
                if (parts.size == 4 && parts[1] == "photos") {
                    val photoId = parts[2]
                    val action = parts[3]
                    if (action == "publish" && method == Method.POST) {
                        return handlePublishPhoto(session, sessionId, photoId)
                    }
                    if (action == "heart" && method == Method.POST) {
                        return handleToggleHeart(session, sessionId, photoId)
                    }
                    if (action == "download" && method == Method.GET) {
                        return handleDownloadSingle(sessionId, photoId)
                    }
                }
                if (parts.size == 3 && parts[1] == "photos" && method == Method.DELETE) {
                    return handleDeletePhoto(sessionId, parts[2])
                }
            }

            // Serve bundled React PWA from assets/public/
            return serveStaticAsset(uri)
        } catch (t: Throwable) {
            return jsonError(Response.Status.INTERNAL_ERROR, t.message ?: "Internal server error")
        }
    }

    private fun handleMedia(uri: String): Response {
        val parts = uri.removePrefix("/media/").split("/")
        if (parts.size < 3) return newFixedLengthResponse(Response.Status.BAD_REQUEST, "text/plain", "Bad media path")
        val sessionId = File(decodeSegment(parts[0])).name
        val kind = parts[1]
        val filename = File(decodeSegment(parts[2])).name
        if (kind != "raw" && kind != "edited") {
            return newFixedLengthResponse(Response.Status.BAD_REQUEST, "text/plain", "Invalid kind")
        }
        val (rawDir, editedDir) = ensureSessionDirs(sessionId)
        val file = File(if (kind == "raw") rawDir else editedDir, filename)
        if (!file.exists()) {
            return newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "Not found")
        }
        val mime = guessMime(filename)
        val resp = newFixedLengthResponse(Response.Status.OK, mime, FileInputStream(file), file.length())
        resp.addHeader("Cache-Control", "public, max-age=3600")
        return withCors(resp)
    }

    private fun handleHealth(): Response {
        val ips = getLocalIpv4List()
        val preferred = if (ips.length() > 0) ips.getJSONObject(0).getString("address") else "127.0.0.1"
        synchronized(lock) {
            val payload = JSONObject()
                .put("ok", true)
                .put("port", httpPort)
                .put("ftpPort", ftpServer.activePort)
                .put("ips", ips)
                .put("preferredIp", preferred)
                .put("incomingDir", incomingDir.absolutePath)
                .put("activeSessionId", activeSessionId)
                .put("wifiConfig", wifiConfig)
            return jsonResponse(Response.Status.OK, payload)
        }
    }

    private fun handleListSessions(): Response {
        synchronized(lock) {
            val arr = JSONArray()
            sessions.values.sortedByDescending { it.optLong("createdAt", 0L) }.forEach { arr.put(it) }
            val payload = JSONObject()
                .put("activeSessionId", activeSessionId)
                .put("sessions", arr)
                .put("wifiConfig", wifiConfig)
            return jsonResponse(Response.Status.OK, payload)
        }
    }

    private fun handleCreateSession(session: IHTTPSession): Response {
        val body = readJsonBody(session)
        val name = body.optString("name").ifBlank { "Đức Bà · Khách ${sessions.size + 1}" }
        val newId = "ducba-${randomHex(3)}"
        val created = JSONObject()
            .put("id", newId)
            .put("name", name)
            .put("createdAt", System.currentTimeMillis())
            .put("clientDone", false)
            .put("photos", JSONArray())
        synchronized(lock) {
            sessions[newId] = created
            activeSessionId = newId
            ensureSessionDirs(newId)
            saveSessionsLocked()
        }
        broadcast("session:changed", JSONObject().put("activeSessionId", newId).put("session", created))
        return jsonResponse(Response.Status.CREATED, created)
    }

    private fun handleUpdateWifi(session: IHTTPSession): Response {
        val body = readJsonBody(session)
        synchronized(lock) {
            wifiConfig = JSONObject()
                .put("ssid", body.optString("ssid", "").trim())
                .put("password", body.optString("password", ""))
                .put("security", body.optString("security", "WPA"))
            saveSessionsLocked()
            return jsonResponse(Response.Status.OK, wifiConfig)
        }
    }

    private fun handleSavePreset(session: IHTTPSession): Response {
        val body = readJsonBody(session)
        val id = body.optString("id")
        if (id.isBlank() || body.optString("name").isBlank() || body.optJSONObject("params") == null) {
            return jsonError(Response.Status.BAD_REQUEST, "Invalid preset payload")
        }
        synchronized(lock) {
            val next = JSONArray()
            var replaced = false
            for (i in 0 until customPresets.length()) {
                val p = customPresets.getJSONObject(i)
                if (p.optString("id") == id) {
                    next.put(body)
                    replaced = true
                } else {
                    next.put(p)
                }
            }
            if (!replaced) next.put(body)
            customPresets = next
            presetsFile.writeText(customPresets.toString(2), Charsets.UTF_8)
            return jsonResponse(Response.Status.CREATED, JSONObject().put("presets", customPresets))
        }
    }

    private fun handleUploadRaw(session: IHTTPSession, sessionId: String): Response {
        val files = HashMap<String, String>()
        session.parseBody(files)
        val source = session.parameters["source"]?.firstOrNull() ?: "upload"
        val uploadedKeys = files.keys.filter { it.startsWith("photos") }
        if (uploadedKeys.isEmpty()) {
            return jsonError(Response.Status.BAD_REQUEST, "No photos uploaded")
        }

        val added = JSONArray()
        val (rawDir, _) = ensureSessionDirs(sessionId)
        synchronized(lock) {
            if (!sessions.containsKey(sessionId)) {
                return jsonError(Response.Status.NOT_FOUND, "Session not found")
            }
            for ((index, key) in uploadedKeys.withIndex()) {
                val tmpPath = files[key] ?: continue
                val tmpFile = File(tmpPath)
                if (!tmpFile.exists()) continue
                val origName = session.parameters[key]?.firstOrNull()
                    ?: session.parameters["photos"]?.getOrNull(index)
                    ?: "IMG_${System.currentTimeMillis()}.jpg"
                val clean = File(origName).name.replace(Regex("[^a-zA-Z0-9._-]"), "_")
                val unique = "${System.currentTimeMillis()}_${index}_$clean"
                val dest = File(rawDir, unique)
                tmpFile.copyTo(dest, overwrite = true)
                val photoObj = addRawPhotoLocked(sessionId, unique, source)
                added.put(photoObj)
                broadcast("photo:raw", JSONObject().put("sessionId", sessionId).put("photo", photoObj))
            }
            saveSessionsLocked()
        }
        return jsonResponse(Response.Status.CREATED, JSONObject().put("added", added))
    }

    private fun handlePublishPhoto(session: IHTTPSession, sessionId: String, photoId: String): Response {
        val files = HashMap<String, String>()
        session.parseBody(files)
        val tmpPath = files["edited"] ?: files.entries.firstOrNull { it.key != "postData" }?.value
            ?: return jsonError(Response.Status.BAD_REQUEST, "Missing edited file")
        val tmpFile = File(tmpPath)
        if (!tmpFile.exists()) return jsonError(Response.Status.BAD_REQUEST, "Missing temp file")

        val presetId = session.parameters["presetId"]?.firstOrNull()
        val editParamsStr = session.parameters["editParams"]?.firstOrNull()
        val editParamsJson = try {
            if (!editParamsStr.isNullOrBlank()) JSONObject(editParamsStr) else null
        } catch (_: Throwable) {
            null
        }

        val updatedPhoto: JSONObject
        synchronized(lock) {
            val s = sessions[sessionId] ?: return jsonError(Response.Status.NOT_FOUND, "Session not found")
            val (_, photo) = findPhotoLocked(s, photoId) ?: return jsonError(Response.Status.NOT_FOUND, "Photo not found")
            val (_, editedDir) = ensureSessionDirs(sessionId)
            val baseName = File(photo.getString("filename")).nameWithoutExtension
            val editedFilename = "${baseName}_ducba.jpg"
            val dest = File(editedDir, editedFilename)
            tmpFile.copyTo(dest, overwrite = true)

            val encoded = URLEncoder.encode(editedFilename, "UTF-8").replace("+", "%20")
            photo.put("editedFilename", editedFilename)
            photo.put("editedUrl", "/media/$sessionId/edited/$encoded?v=${System.currentTimeMillis()}")
            photo.put("published", true)
            photo.put("presetId", presetId ?: JSONObject.NULL)
            photo.put("editParams", editParamsJson ?: JSONObject.NULL)
            saveSessionsLocked()
            updatedPhoto = photo
        }
        broadcast("photo:published", JSONObject().put("sessionId", sessionId).put("photo", updatedPhoto))
        return jsonResponse(Response.Status.OK, updatedPhoto)
    }

    private fun handleToggleHeart(session: IHTTPSession, sessionId: String, photoId: String): Response {
        val body = readJsonBody(session)
        val updatedPhoto: JSONObject
        synchronized(lock) {
            val s = sessions[sessionId] ?: return jsonError(Response.Status.NOT_FOUND, "Session not found")
            val (_, photo) = findPhotoLocked(s, photoId) ?: return jsonError(Response.Status.NOT_FOUND, "Photo not found")
            val nextHeart = if (body.has("hearted")) body.getBoolean("hearted") else !photo.optBoolean("hearted", false)
            photo.put("hearted", nextHeart)
            photo.put("heartedAt", if (nextHeart) System.currentTimeMillis() else JSONObject.NULL)
            saveSessionsLocked()
            updatedPhoto = photo
        }
        broadcast("photo:hearted", JSONObject().put("sessionId", sessionId).put("photo", updatedPhoto))
        return jsonResponse(Response.Status.OK, updatedPhoto)
    }

    private fun handleClientDone(session: IHTTPSession, sessionId: String): Response {
        val body = readJsonBody(session)
        val done = if (body.has("done")) body.getBoolean("done") else true
        var heartedCount = 0
        val updatedSession: JSONObject
        synchronized(lock) {
            val s = sessions[sessionId] ?: return jsonError(Response.Status.NOT_FOUND, "Session not found")
            s.put("clientDone", done)
            val arr = s.optJSONArray("photos") ?: JSONArray()
            for (i in 0 until arr.length()) {
                val p = arr.getJSONObject(i)
                if (p.optBoolean("published") && p.optBoolean("hearted")) heartedCount++
            }
            saveSessionsLocked()
            updatedSession = s
        }
        broadcast(
            "session:done",
            JSONObject().put("sessionId", sessionId).put("clientDone", done).put("heartedCount", heartedCount),
        )
        return jsonResponse(Response.Status.OK, JSONObject().put("session", updatedSession).put("heartedCount", heartedCount))
    }

    private fun handleDeletePhoto(sessionId: String, photoId: String): Response {
        synchronized(lock) {
            val s = sessions[sessionId] ?: return jsonError(Response.Status.NOT_FOUND, "Session not found")
            val (idx, photo) = findPhotoLocked(s, photoId) ?: return jsonError(Response.Status.NOT_FOUND, "Photo not found")
            val (rawDir, editedDir) = ensureSessionDirs(sessionId)
            photo.optString("filename").takeIf { it.isNotBlank() }?.let { File(rawDir, it).delete() }
            photo.optString("editedFilename").takeIf { it.isNotBlank() && it != "null" }?.let { File(editedDir, it).delete() }
            val arr = s.getJSONArray("photos")
            val next = JSONArray()
            for (i in 0 until arr.length()) {
                if (i != idx) next.put(arr.get(i))
            }
            s.put("photos", next)
            saveSessionsLocked()
        }
        broadcast("photo:deleted", JSONObject().put("sessionId", sessionId).put("photoId", photoId))
        return jsonResponse(Response.Status.OK, JSONObject().put("ok", true))
    }

    private fun handleDownloadSingle(sessionId: String, photoId: String): Response {
        val file: File
        val downloadName: String
        synchronized(lock) {
            val s = sessions[sessionId] ?: return jsonError(Response.Status.NOT_FOUND, "Session not found")
            val (_, photo) = findPhotoLocked(s, photoId) ?: return jsonError(Response.Status.NOT_FOUND, "Photo not found")
            val (rawDir, editedDir) = ensureSessionDirs(sessionId)
            val editedName = photo.optString("editedFilename", "")
            val rawName = photo.getString("filename")
            if (editedName.isNotBlank() && editedName != "null" && File(editedDir, editedName).exists()) {
                file = File(editedDir, editedName)
                downloadName = editedName
            } else {
                file = File(rawDir, rawName)
                downloadName = rawName
            }
        }
        if (!file.exists()) return jsonError(Response.Status.NOT_FOUND, "File not found")
        val resp = newFixedLengthResponse(Response.Status.OK, "image/jpeg", FileInputStream(file), file.length())
        resp.addHeader("Content-Disposition", "attachment; filename=\"$downloadName\"")
        return withCors(resp)
    }

    private fun handleDownloadZip(session: IHTTPSession, sessionId: String): Response {
        val scope = session.parameters["scope"]?.firstOrNull() ?: "hearted"
        val filesToZip = ArrayList<Pair<String, File>>()
        synchronized(lock) {
            val s = sessions[sessionId] ?: return jsonError(Response.Status.NOT_FOUND, "Session not found")
            val (rawDir, editedDir) = ensureSessionDirs(sessionId)
            val arr = s.optJSONArray("photos") ?: JSONArray()
            for (i in 0 until arr.length()) {
                val p = arr.getJSONObject(i)
                if (!p.optBoolean("published")) continue
                if (scope != "all" && !p.optBoolean("hearted")) continue
                val editedName = p.optString("editedFilename", "")
                val rawName = p.getString("filename")
                val f = if (editedName.isNotBlank() && editedName != "null" && File(editedDir, editedName).exists()) {
                    File(editedDir, editedName)
                } else {
                    File(rawDir, rawName)
                }
                if (f.exists()) {
                    filesToZip.add((editedName.takeIf { it.isNotBlank() && it != "null" } ?: rawName) to f)
                }
            }
        }
        if (filesToZip.isEmpty()) {
            return jsonError(Response.Status.BAD_REQUEST, "Chưa có ảnh nào được chọn để tải")
        }

        val zipFile = File(context.cacheDir, "DucBaSnap_${sessionId}_${System.currentTimeMillis()}.zip")
        ZipOutputStream(FileOutputStream(zipFile)).use { zos ->
            zos.setLevel(Deflater.BEST_SPEED)
            filesToZip.forEachIndexed { idx, (name, file) ->
                val entryName = "${String.format(Locale.US, "%02d", idx + 1)}_$name"
                zos.putNextEntry(ZipEntry(entryName))
                FileInputStream(file).use { it.copyTo(zos) }
                zos.closeEntry()
            }
        }
        val resp = newFixedLengthResponse(Response.Status.OK, "application/zip", FileInputStream(zipFile), zipFile.length())
        resp.addHeader("Content-Disposition", "attachment; filename=\"DucBaSnap_${sessionId}_$scope.zip\"")
        return withCors(resp)
    }

    private fun handleQr(session: IHTTPSession, sessionId: String): Response {
        synchronized(lock) {
            if (!sessions.containsKey(sessionId)) {
                return jsonError(Response.Status.NOT_FOUND, "Session not found")
            }
        }
        val ips = getLocalIpv4List()
        val preferred = if (ips.length() > 0) ips.getJSONObject(0).getString("address") else "127.0.0.1"
        val reqHost = session.parameters["host"]?.firstOrNull()?.takeIf { it.isNotBlank() }
        val baseHost = reqHost ?: "$preferred:$httpPort"
        val encId = URLEncoder.encode(sessionId, "UTF-8")
        val clientUrl = "http://$baseHost/?mode=client&session=$encId"
        val selectedUrl = "http://$baseHost/?mode=client&session=$encId&tab=selected"
        val zipUrl = "http://$baseHost/api/sessions/$encId/download-zip?scope=hearted"

        val payload = JSONObject()
            .put("clientUrl", clientUrl)
            .put("selectedUrl", selectedUrl)
            .put("zipUrl", zipUrl)
            .put("clientQrDataUrl", generateQrDataUrl(clientUrl, 420))
            .put("selectedQrDataUrl", generateQrDataUrl(selectedUrl, 420))
            .put("zipQrDataUrl", generateQrDataUrl(zipUrl, 420))
            .put("wifiConfig", wifiConfig)

        val ssid = wifiConfig.optString("ssid", "")
        if (ssid.isNotBlank()) {
            val pass = wifiConfig.optString("password", "")
            val sec = wifiConfig.optString("security", "WPA")
            val wifiPayload = if (pass.isNotBlank()) "WIFI:T:$sec;S:$ssid;P:$pass;;" else "WIFI:T:nopass;S:$ssid;;"
            payload.put("wifiQrDataUrl", generateQrDataUrl(wifiPayload, 320))
        } else {
            payload.put("wifiQrDataUrl", JSONObject.NULL)
        }
        return jsonResponse(Response.Status.OK, payload)
    }

    private fun generateQrDataUrl(content: String, size: Int): String {
        val hints = mapOf(EncodeHintType.MARGIN to 1)
        val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, size, size, hints)
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.RGB_565)
        for (x in 0 until size) {
            for (y in 0 until size) {
                bmp.setPixel(x, y, if (matrix.get(x, y)) Color.rgb(26, 17, 14) else Color.WHITE)
            }
        }
        val baos = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.PNG, 100, baos)
        val b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
        return "data:image/png;base64,$b64"
    }

    private fun serveStaticAsset(uri: String): Response {
        val clean = uri.substringBefore("?").trimStart('/')
        val candidate = if (clean.isEmpty()) "public/index.html" else "public/$clean"
        val stream = try {
            context.assets.open(candidate)
        } catch (_: Throwable) {
            context.assets.open("public/index.html")
        }
        val effectiveName = if (clean.isEmpty() || !clean.contains('.')) "index.html" else clean
        return withCors(newChunkedResponse(Response.Status.OK, guessMime(effectiveName), stream))
    }

    private fun getLocalIpv4List(): JSONArray {
        val list = ArrayList<Triple<Int, String, String>>()
        try {
            val ifaces = NetworkInterface.getNetworkInterfaces()
            while (ifaces.hasMoreElements()) {
                val iface = ifaces.nextElement()
                if (!iface.isUp || iface.isLoopback) continue
                val name = iface.name ?: "net"
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val ip = addr.hostAddress ?: continue
                        val lower = name.lowercase(Locale.US)
                        val prio = when {
                            ip.startsWith("192.168.43.") || ip.startsWith("192.168.137.") -> 0
                            lower.contains("wlan") || lower.contains("ap") || lower.contains("swlan") -> 1
                            ip.startsWith("192.168.") -> 2
                            else -> 3
                        }
                        list.add(Triple(prio, name, ip))
                    }
                }
            }
        } catch (_: Throwable) {
        }
        list.sortBy { it.first }
        val arr = JSONArray()
        for ((prio, name, ip) in list) {
            arr.put(JSONObject().put("name", name).put("address", ip).put("priority", prio))
        }
        return arr
    }

    private fun readJsonBody(session: IHTTPSession): JSONObject {
        val files = HashMap<String, String>()
        session.parseBody(files)
        val raw = files["postData"] ?: return JSONObject()
        return try {
            JSONObject(raw)
        } catch (_: Throwable) {
            JSONObject()
        }
    }

    private fun jsonResponse(status: Response.Status, obj: JSONObject): Response {
        return withCors(newFixedLengthResponse(status, "application/json; charset=utf-8", obj.toString()))
    }

    private fun jsonError(status: Response.Status, message: String): Response {
        return jsonResponse(status, JSONObject().put("error", message))
    }

    private fun withCors(resp: Response): Response {
        resp.addHeader("Access-Control-Allow-Origin", "*")
        resp.addHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        resp.addHeader("Access-Control-Allow-Headers", "Content-Type")
        return resp
    }

    private fun decodeSegment(s: String): String {
        return try {
            URLDecoder.decode(s, "UTF-8")
        } catch (_: Throwable) {
            s
        }
    }

    private fun guessMime(filename: String): String {
        return when (filename.substringAfterLast('.', "").lowercase(Locale.US)) {
            "html" -> "text/html; charset=utf-8"
            "js", "mjs" -> "application/javascript; charset=utf-8"
            "css" -> "text/css; charset=utf-8"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "webp" -> "image/webp"
            "json", "webmanifest" -> "application/json; charset=utf-8"
            else -> "application/octet-stream"
        }
    }
}

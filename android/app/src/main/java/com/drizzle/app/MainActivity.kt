package com.drizzle.app

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.*
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap

class MainActivity : ComponentActivity() {
    private lateinit var viewport: FrameLayout
    private lateinit var bars: WindowInsetsControllerCompat
    private var globe: WebView? = null
    private var feeds: FeedClient? = null
    private var camera = ""

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        bars = WindowInsetsControllerCompat(window, window.decorView).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
        viewport = FrameLayout(this).apply { setBackgroundColor(0xFF0D1117.toInt()) }
        ViewCompat.setOnApplyWindowInsetsListener(viewport) { view, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            insets
        }
        setContentView(viewport)
        bars.hide(WindowInsetsCompat.Type.systemBars())
        ViewCompat.requestApplyInsets(viewport)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onStart() {
        super.onStart()
        if (globe != null) return
        val client = FeedClient()
        feeds = client
        val view = WebView(this).apply {
            setBackgroundColor(0xFF0D1117.toInt())
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.textZoom = 100
            webViewClient = client
        }
        viewport.addView(view)
        globe = view
        view.loadUrl("https://app.local/mrww.html#" + Uri.encode(camera))
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) bars.hide(WindowInsetsCompat.Type.systemBars())
    }

    override fun onPause() {
        globe?.evaluateJavascript("window.drizzleState && window.drizzleState()") { value ->
            if (value != null && value.length < 256 && value.startsWith("[")) camera = value
        }
        super.onPause()
    }

    // Stopped activities keep only camera preferences. Recreate the renderer
    // from the bundled page and its existing on-disk weather cache on return.
    override fun onStop() {
        releaseGlobe()
        super.onStop()
    }

    override fun onDestroy() {
        releaseGlobe()
        super.onDestroy()
    }

    private fun releaseGlobe() {
        feeds?.cancel()
        feeds = null
        globe?.let {
            viewport.removeView(it)
            it.stopLoading()
            it.destroy()
        }
        globe = null
    }

    private inner class FeedClient : WebViewClient() {
        private val active = ConcurrentHashMap.newKeySet<HttpURLConnection>()
        @Volatile private var stopped = false

        fun cancel() {
            stopped = true
            if (active.isNotEmpty()) Thread {
                active.forEach { it.disconnect() }
                active.clear()
            }.start()
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url
            if (request.isForMainFrame && request.hasGesture() && url.scheme == "https" && url.host != "app.local")
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, url)) }
            return true
        }

        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
            val uri = request.url
            if (stopped || uri.scheme != "https" || uri.authority != "app.local") return response(403)
            if (uri.path == "/mrww.html" && request.isForMainFrame)
                return WebResourceResponse("text/html", "UTF-8", assets.open("mrww.html"))
            if (uri.path != "/mrww-fetch" || request.method != "GET") return response(404)
            var connection: HttpURLConnection? = null
            try {
                val url = URL(uri.getQueryParameter("url") ?: return response(403))
                if (url.protocol != "https" || url.host !in hosts || url.port != -1 || url.userInfo != null)
                    return response(403)
                val http = url.openConnection() as HttpURLConnection
                connection = http
                http.instanceFollowRedirects = false
                http.connectTimeout = 12000
                http.readTimeout = 12000
                active.add(http)
                if (stopped) return response(503)
                val code = http.responseCode
                if (code != 200 || http.contentLength > MAX_BYTES)
                    return response(if (code == 404) 404 else 503)
                // Stream directly to WebView. Never hold two copies of a TIFF in the Java heap.
                val body = object : FilterInputStream(http.inputStream) {
                    private var remaining = MAX_BYTES
                    private fun count(n: Int) {
                        if (n > 0) remaining -= n
                        if (remaining < 0 || stopped) throw IOException("Radar stream closed")
                    }
                    override fun read(): Int = super.read().also { if (it >= 0) count(1) }
                    override fun read(b: ByteArray, off: Int, len: Int): Int =
                        super.read(b, off, len).also { count(it) }
                    override fun close() {
                        try { super.close() } finally {
                            active.remove(http)
                            http.disconnect()
                        }
                    }
                }
                val result = response(200, body)
                connection = null // Stream now owns the connection.
                return result
            } catch (_: Exception) {
                return response(503)
            } finally {
                connection?.let { active.remove(it); it.disconnect() }
            }
        }

        private fun response(status: Int, stream: InputStream = ByteArray(0).inputStream()) =
            WebResourceResponse("application/octet-stream", null, status,
                if (status == 200) "OK" else "Unavailable", mapOf("Cache-Control" to "no-store"), stream)
    }

    companion object {
        private const val MAX_BYTES = 32_000_000
        private val hosts = setOf("sirocco.accuweather.com", "aviationweather.gov", "dss.imd.gov.in",
            "www.jma.go.jp", "geo.weather.gc.ca", "api-open.data.gov.sg",
            "dgs-backend-app-assets-production.s3.ap-southeast-1.amazonaws.com",
            "object-store.os-api.cci1.ecmwf.int", "s3.waw3-1.cloudferro.com", "noaa-mrms-pds.s3.amazonaws.com")
    }
}

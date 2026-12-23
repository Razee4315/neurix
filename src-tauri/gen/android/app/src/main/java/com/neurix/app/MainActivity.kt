package com.neurix.app

import android.webkit.WebView

class MainActivity : TauriActivity() {
  // Two tiny bridges to the web layer; everything else goes through Tauri's
  // own IPC. One keeps the screen on while a model downloads, the other lets
  // the theme color the system bars.
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(ScreenBridge(this), "NeurixScreen")
    webView.addJavascriptInterface(SystemBarsBridge(this), "NeurixBars")
  }
}

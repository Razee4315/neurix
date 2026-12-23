package com.neurix.app

import android.app.Activity
import android.view.WindowManager
import android.webkit.JavascriptInterface

/**
 * Called from the web layer as `window.NeurixScreen` while a model downloads.
 *
 * Android stops an app it cannot see, and a model takes minutes, so the
 * screen stays on instead of locking half way. This needs no permission and
 * no background service, and ends with the download or when the app is left.
 */
class ScreenBridge(private val activity: Activity) {
  @JavascriptInterface
  fun keepOn(on: Boolean) {
    activity.runOnUiThread {
      val flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
      if (on) activity.window.addFlags(flag) else activity.window.clearFlags(flag)
    }
  }
}

package com.ticketonsale.fan

import android.content.ActivityNotFoundException
import android.net.Uri
import android.provider.DocumentsContract
import androidx.activity.result.contract.ActivityResultContracts.CreateDocument
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

// The Stripe payment sheet is a fragment, so the activity has to host fragments.
class MainActivity : FlutterFragmentActivity() {
    private class Saving(val text: String, val result: MethodChannel.Result)

    private var saving: Saving? = null
    private val picker = registerForActivityResult(CreateDocument("application/json"), ::write)

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.ticketonsale.fan/files")
            .setMethodCallHandler { call, result ->
                if (call.method == "save") {
                    save(call.argument<String>("name")!!, call.argument<String>("text")!!, result)
                } else {
                    result.notImplemented()
                }
            }
    }

    private fun save(name: String, text: String, result: MethodChannel.Result) {
        if (saving != null) return result.error("busy", null, null)
        saving = Saving(text, result)
        try {
            picker.launch(name)
        } catch (e: ActivityNotFoundException) {
            saving = null
            result.error("no_picker", e.message, null)
        }
    }

    private fun write(target: Uri?) {
        val job = saving
        saving = null
        if (job == null) {
            // Android ended the app behind the window, and the text went with it.
            target?.let(::remove)
            return
        }
        if (target == null) return job.result.success(false)
        try {
            contentResolver.openOutputStream(target, "wt")!!.use {
                it.write(job.text.toByteArray())
            }
            job.result.success(true)
        } catch (e: Exception) {
            remove(target)
            job.result.error("write_failed", e.message, null)
        }
    }

    private fun remove(target: Uri) {
        try {
            DocumentsContract.deleteDocument(contentResolver, target)
        } catch (e: Exception) {
            // Some storage apps do not allow it; the empty file stays.
        }
    }
}

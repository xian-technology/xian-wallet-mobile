package org.xian.savefile

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.io.Serializable
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The system's "save as" dialog. The app may write the one file the person chooses, nothing else. */
class SaveFileModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("XianSaveFile")

    lateinit var dialog: AppContextActivityResultLauncher<NewFile, String?>

    RegisterActivityContracts {
      dialog = registerForActivityResult(NewFileContract())
    }

    /** Whether the file was saved, or the dialog was closed. */
    AsyncFunction("save") Coroutine { name: String, mimeType: String, contents: String ->
      val target = dialog.launch(NewFile(name, mimeType)) ?: return@Coroutine false
      val resolver = requireNotNull(appContext.reactContext).contentResolver
      withContext(Dispatchers.IO) {
        val stream = resolver.openOutputStream(Uri.parse(target), "wt") ?: throw IOException("This place cannot be written to.")
        stream.use { it.write(contents.toByteArray()) }
      }
      true
    }
  }
}

private data class NewFile(val name: String, val mimeType: String) : Serializable

private class NewFileContract : AppContextActivityResultContract<NewFile, String?> {
  override fun createIntent(context: Context, input: NewFile): Intent =
    Intent(Intent.ACTION_CREATE_DOCUMENT)
      .addCategory(Intent.CATEGORY_OPENABLE)
      .setType(input.mimeType)
      .putExtra(Intent.EXTRA_TITLE, input.name)

  override fun parseResult(input: NewFile, resultCode: Int, intent: Intent?): String? =
    if (resultCode == Activity.RESULT_OK) intent?.data?.toString() else null
}

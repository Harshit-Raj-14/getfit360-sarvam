package com.getfit360.foodlabeler

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.label.ImageLabeling
import com.google.mlkit.vision.label.defaults.ImageLabelerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Says what is in a picture, on the phone itself, with Google's ML Kit: "Food", "Dish",
// "Vegetable" and the like. Auto-scan uses it to pass over gallery photos that are not food
// (people, documents, places) without them ever leaving the phone.

class FoodLabelerException(message: String?, cause: Throwable?) : CodedException("ERR_FOOD_LABELER", message ?: "The picture couldn't be read", cause)

class FoodLabelerModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val labeler by lazy {
    ImageLabeling.getClient(ImageLabelerOptions.Builder().setConfidenceThreshold(0.3f).build())
  }

  override fun definition() = ModuleDefinition {
    Name("FoodLabeler")

    // What the picture at `uri` (a file:// or content:// address) shows, most likely first.
    AsyncFunction("label") { uri: String, promise: Promise ->
      val image = try {
        InputImage.fromFilePath(context, Uri.parse(uri))
      } catch (e: Exception) {
        promise.reject(FoodLabelerException(e.message, e))
        return@AsyncFunction
      }
      labeler.process(image)
        .addOnSuccessListener { labels ->
          promise.resolve(labels.map { mapOf("label" to it.text, "confidence" to it.confidence.toDouble()) })
        }
        .addOnFailureListener { e -> promise.reject(FoodLabelerException(e.message, e)) }
    }
  }
}

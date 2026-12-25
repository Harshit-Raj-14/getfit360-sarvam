package com.getfit360.steprecorder

import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.fitness.FitnessLocal
import com.google.android.gms.fitness.LocalRecordingClient
import com.google.android.gms.fitness.data.LocalDataType
import com.google.android.gms.fitness.data.LocalField
import com.google.android.gms.fitness.request.LocalDataReadRequest
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.TimeUnit
import kotlin.math.ceil

// Steps counted by the phone itself, kept by Google Play services (the Recording API on
// mobile). Once the app has subscribed, Play services goes on reading the phone's step
// sensor in the background, whether or not the app is open, and keeps up to ten days of it
// on the phone. It needs no Google account and no other health app.
//
// The app must hold the ACTIVITY_RECOGNITION permission before it subscribes; asking for it
// is done from JavaScript.

class StepRecorderException(message: String?, cause: Throwable?) : CodedException("ERR_STEP_RECORDER", message ?: "Step recording failed", cause)

class StepRecorderModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val client
    get() = FitnessLocal.getLocalRecordingClient(context)

  override fun definition() = ModuleDefinition {
    Name("StepRecorder")

    // False on a phone without Google Play services, or with one too old to record.
    Function("isAvailable") {
      GoogleApiAvailability.getInstance()
        .isGooglePlayServicesAvailable(context, LocalRecordingClient.LOCAL_RECORDING_CLIENT_MIN_VERSION_CODE) == ConnectionResult.SUCCESS
    }

    // Starts the recording, or renews it. Safe to call every time the app is opened.
    AsyncFunction("subscribe") { promise: Promise ->
      client.subscribe(LocalDataType.TYPE_STEP_COUNT_DELTA)
        .addOnSuccessListener { promise.resolve(null) }
        .addOnFailureListener { e -> promise.reject(StepRecorderException(e.message, e)) }
    }

    // Stops the recording. What was recorded can no longer be read afterwards.
    AsyncFunction("unsubscribe") { promise: Promise ->
      client.unsubscribe(LocalDataType.TYPE_STEP_COUNT_DELTA)
        .addOnSuccessListener { promise.resolve(null) }
        .addOnFailureListener { e -> promise.reject(StepRecorderException(e.message, e)) }
    }

    // Steps recorded between two moments, given in milliseconds since 1970.
    AsyncFunction("stepsBetween") { fromMs: Double, toMs: Double, promise: Promise ->
      val from = (fromMs / 1000).toLong()
      val to = ceil(toMs / 1000).toLong()
      if (to <= from) {
        promise.resolve(0)
        return@AsyncFunction
      }
      // One bucket as long as the whole stretch, so its steps come back as one total.
      val request = LocalDataReadRequest.Builder()
        .aggregate(LocalDataType.TYPE_STEP_COUNT_DELTA)
        .bucketByTime((to - from).coerceAtMost(Int.MAX_VALUE.toLong()).toInt(), TimeUnit.SECONDS)
        .setTimeRange(from, to, TimeUnit.SECONDS)
        .build()
      client.readData(request)
        .addOnSuccessListener { response ->
          var steps = 0
          for (dataSet in response.buckets.flatMap { it.dataSets }) {
            for (point in dataSet.dataPoints) steps += point.getValue(LocalField.FIELD_STEPS).asInt()
          }
          promise.resolve(steps)
        }
        .addOnFailureListener { e -> promise.reject(StepRecorderException(e.message, e)) }
    }
  }
}

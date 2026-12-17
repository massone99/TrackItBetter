package expo.modules.vbtvision

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Matrix
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.ViewGroup
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.MirrorMode
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.video.FallbackStrategy
import androidx.camera.video.FileOutputOptions
import androidx.camera.video.Quality
import androidx.camera.video.QualitySelector
import androidx.camera.video.Recorder
import androidx.camera.video.Recording
import androidx.camera.video.VideoCapture
import androidx.camera.video.VideoRecordEvent
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarkerResult
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.io.FileInputStream
import java.lang.ref.WeakReference
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.max

/**
 * Native CameraX + MediaPipe PoseLandmarker LIVE_STREAM view for causal real-time VBT.
 * Uses TextureView (COMPATIBLE mode) + explicit React Native layout passes so CameraX
 * composites cleanly under Skia overlays without rendering a 0x0 black surface.
 * Also binds VideoCapture<Recorder> so live sessions save the original playable MP4
 * directly to app-private storage (save-first).
 */
class VbtLiveCameraView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  companion object {
    @Volatile
    var currentInstance: WeakReference<VbtLiveCameraView>? = null
  }

  private val onLiveFrame by EventDispatcher()
  private val onLiveError by EventDispatcher()

  private val previewView = PreviewView(context).apply {
    layoutParams = LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    // COMPATIBLE (TextureView) is required inside React Native views with overflow:hidden and Skia overlays.
    implementationMode = PreviewView.ImplementationMode.COMPATIBLE
    scaleType = PreviewView.ScaleType.FILL_CENTER
  }

  private val mainHandler = Handler(Looper.getMainLooper())
  private val executor = Executors.newSingleThreadExecutor()
  private var cameraProvider: ProcessCameraProvider? = null
  private var videoCapture: VideoCapture<Recorder>? = null
  private var activeRecording: Recording? = null
  private var recordingOutputFile: File? = null
  @Volatile private var recordingStartMs: Long = -1L
  private var pendingStopCallback: ((Map<String, Any?>) -> Unit)? = null
  private var lastFinalizedResult: Map<String, Any?>? = null
  @Volatile private var landmarker: PoseLandmarker? = null
  @Volatile private var isDestroyed = false
  @Volatile private var lastDetectTsMs: Long = -1L
  private val loadingLandmarker = AtomicBoolean(false)
  private var loadedModelUri: String? = null
  private var lastEmptyEmitMs: Long = 0L
  private var layoutRequested = false

  var active: Boolean = false
    set(value) {
      field = value
      if (value) startCameraIfReady() else stopCamera()
    }

  var modelUri: String? = null
    set(value) {
      field = value
      if (!value.isNullOrBlank()) {
        ensureLandmarkerAsync(value)
      }
      if (active) startCameraIfReady()
    }

  var facingFront: Boolean = false
    set(value) {
      if (field == value) return
      field = value
      if (active) startCameraIfReady()
    }

  init {
    addView(previewView)
    currentInstance = WeakReference(this)
  }

  /**
   * React Native Android suppresses native requestLayout() on host views after Yoga runs.
   * CameraX adds its internal TextureView asynchronously, so we explicitly re-measure and
   * re-layout children to keep PreviewView matched to this view's actual bounds.
   */
  override fun requestLayout() {
    super.requestLayout()
    scheduleRelayout()
  }

  private fun scheduleRelayout() {
    if (layoutRequested) return
    layoutRequested = true
    post {
      layoutRequested = false
      if (width > 0 && height > 0) {
        measure(
          MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
          MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY),
        )
        layout(left, top, right, bottom)
      }
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    isDestroyed = false
    currentInstance = WeakReference(this)
    if (active) {
      startCameraIfReady()
    }
  }

  private fun startCameraIfReady() {
    if (isDestroyed || !active || !isAttachedToWindow) return
    val lifecycleOwner = appContext.currentActivity as? LifecycleOwner
    if (lifecycleOwner == null) {
      emitError("Camera lifecycle owner unavailable.")
      return
    }

    val mUri = modelUri
    if (!mUri.isNullOrBlank()) {
      ensureLandmarkerAsync(mUri)
    }

    val providerFuture = ProcessCameraProvider.getInstance(context)
    providerFuture.addListener({
      if (isDestroyed || !active || !isAttachedToWindow) return@addListener
      try {
        val provider = providerFuture.get()
        cameraProvider = provider
        // Finalize any in-flight recording cleanly before rebinding (e.g. camera flip).
        try {
          activeRecording?.stop()
        } catch (_: Throwable) {
        }
        provider.unbindAll()

        val aspect16x9 = ResolutionSelector.Builder()
          .setAspectRatioStrategy(AspectRatioStrategy.RATIO_16_9_FALLBACK_AUTO_STRATEGY)
          .build()

        val preview = Preview.Builder()
          .setResolutionSelector(aspect16x9)
          .build()
          .also {
            it.surfaceProvider = previewView.surfaceProvider
          }

        val analysis = ImageAnalysis.Builder()
          .setResolutionSelector(aspect16x9)
          .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
          .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
          .build()

        analysis.setAnalyzer(executor) { imageProxy ->
          processFrame(imageProxy)
        }

        val recorder = Recorder.Builder()
          .setQualitySelector(
            QualitySelector.fromOrderedList(
              listOf(Quality.HD, Quality.SD, Quality.LOWEST),
              FallbackStrategy.lowerQualityOrHigherThan(Quality.SD),
            )
          )
          .build()
        val capture = VideoCapture.Builder(recorder)
          .setMirrorMode(MirrorMode.MIRROR_MODE_ON_FRONT_ONLY)
          .build()

        val selector = if (facingFront) {
          CameraSelector.DEFAULT_FRONT_CAMERA
        } else {
          CameraSelector.DEFAULT_BACK_CAMERA
        }

        try {
          provider.bindToLifecycle(lifecycleOwner, selector, preview, analysis, capture)
          videoCapture = capture
        } catch (_: Throwable) {
          // Some camera hardware supports only 2 simultaneous streams; keep live tracking working.
          provider.unbindAll()
          provider.bindToLifecycle(lifecycleOwner, selector, preview, analysis)
          videoCapture = null
        }

        scheduleRelayout()
      } catch (t: Throwable) {
        emitError(t.message ?: "Failed to start CameraX preview.")
      }
    }, ContextCompat.getMainExecutor(context))
  }

  /**
   * Starts recording the live camera feed directly to `outputUriOrPath` (save-first).
   * Resolves once CameraX emits VideoRecordEvent.Start (with the exact monotonic start timestamp)
   * or falls back safely if VideoCapture is unavailable on this device.
   */
  fun startVideoRecording(outputUriOrPath: String, callback: (Map<String, Any?>) -> Unit) {
    val resolved = AtomicBoolean(false)
    val resolveOnce: (Map<String, Any?>) -> Unit = { res ->
      if (resolved.compareAndSet(false, true)) {
        callback(res)
      }
    }

    mainHandler.post {
      val fallbackTs = SystemClock.elapsedRealtime().toDouble()
      if (isDestroyed || !isAttachedToWindow) {
        resolveOnce(
          mapOf(
            "started" to false,
            "uri" to null,
            "recordingStartMs" to fallbackTs,
            "reason" to "camera_view_detached",
          )
        )
        return@post
      }

      if (activeRecording != null) {
        resolveOnce(
          mapOf(
            "started" to true,
            "uri" to recordingOutputFile?.let { Uri.fromFile(it).toString() },
            "recordingStartMs" to if (recordingStartMs > 0) recordingStartMs.toDouble() else fallbackTs,
          )
        )
        return@post
      }

      val capture = videoCapture
      if (capture == null) {
        resolveOnce(
          mapOf(
            "started" to false,
            "uri" to null,
            "recordingStartMs" to fallbackTs,
            "reason" to "video_capture_unavailable",
          )
        )
        return@post
      }

      try {
        val path = if (outputUriOrPath.startsWith("file://")) {
          Uri.parse(outputUriOrPath).path ?: outputUriOrPath
        } else {
          outputUriOrPath
        }
        val outFile = File(path)
        outFile.parentFile?.mkdirs()

        lastFinalizedResult = null
        recordingOutputFile = outFile
        recordingStartMs = SystemClock.elapsedRealtime()

        val fileOptions = FileOutputOptions.Builder(outFile).build()
        activeRecording = capture.output
          .prepareRecording(context.applicationContext, fileOptions)
          .start(ContextCompat.getMainExecutor(context)) { event ->
            when (event) {
              is VideoRecordEvent.Start -> {
                recordingStartMs = SystemClock.elapsedRealtime()
                resolveOnce(
                  mapOf(
                    "started" to true,
                    "uri" to Uri.fromFile(outFile).toString(),
                    "recordingStartMs" to recordingStartMs.toDouble(),
                  )
                )
              }
              is VideoRecordEvent.Finalize -> {
                val recFile = recordingOutputFile ?: outFile
                val startMs = recordingStartMs
                activeRecording = null
                recordingOutputFile = null
                recordingStartMs = -1L

                val hasFatalError = event.hasError() &&
                  event.error != VideoRecordEvent.Finalize.ERROR_NONE &&
                  event.error != VideoRecordEvent.Finalize.ERROR_SOURCE_INACTIVE
                val fileOk = recFile.exists() && recFile.length() > 0L
                val resultMap = mapOf<String, Any?>(
                  "uri" to if (fileOk && !hasFatalError) Uri.fromFile(recFile).toString() else null,
                  "sizeBytes" to if (recFile.exists()) recFile.length().toDouble() else 0.0,
                  "durationMs" to (event.recordingStats.recordedDurationNanos / 1_000_000.0),
                  "recordingStartMs" to startMs.toDouble(),
                  "error" to if (hasFatalError) {
                    "Video recording error (${event.error}): ${event.cause?.message ?: "unknown"}"
                  } else {
                    null
                  },
                )
                lastFinalizedResult = resultMap

                resolveOnce(
                  mapOf(
                    "started" to false,
                    "uri" to resultMap["uri"],
                    "recordingStartMs" to fallbackTs,
                    "reason" to (resultMap["error"] ?: "finalized_before_start"),
                  )
                )

                val stopCb = pendingStopCallback
                pendingStopCallback = null
                stopCb?.invoke(resultMap)
              }
            }
          }

        // Guard against devices that delay Start event; never block live start indefinitely.
        mainHandler.postDelayed({
          resolveOnce(
            mapOf(
              "started" to (activeRecording != null),
              "uri" to Uri.fromFile(outFile).toString(),
              "recordingStartMs" to recordingStartMs.toDouble(),
            )
          )
        }, 1500L)
      } catch (t: Throwable) {
        activeRecording = null
        recordingOutputFile = null
        recordingStartMs = -1L
        resolveOnce(
          mapOf(
            "started" to false,
            "uri" to null,
            "recordingStartMs" to fallbackTs,
            "reason" to (t.message ?: "start_recording_failed"),
          )
        )
      }
    }
  }

  /**
   * Stops the active MP4 recording and waits for CameraX VideoRecordEvent.Finalize so the
   * MP4 moov atom is flushed and guaranteed playable. Never hangs: falls back after timeout.
   */
  fun stopVideoRecording(callback: (Map<String, Any?>) -> Unit) {
    val completed = AtomicBoolean(false)
    val completeOnce: (Map<String, Any?>) -> Unit = { res ->
      if (completed.compareAndSet(false, true)) {
        lastFinalizedResult = null
        callback(res)
      }
    }

    mainHandler.post {
      val current = activeRecording
      if (current == null) {
        val cached = lastFinalizedResult
        completeOnce(
          cached ?: mapOf(
            "uri" to null,
            "sizeBytes" to 0.0,
            "durationMs" to 0.0,
            "recordingStartMs" to -1.0,
            "error" to null,
          )
        )
        return@post
      }

      pendingStopCallback = completeOnce

      val fallbackFile = recordingOutputFile
      val fallbackStartMs = recordingStartMs
      try {
        current.stop()
      } catch (t: Throwable) {
        pendingStopCallback = null
        activeRecording = null
        val fileOk = fallbackFile != null && fallbackFile.exists() && fallbackFile.length() > 0L
        completeOnce(
          mapOf(
            "uri" to if (fileOk) Uri.fromFile(fallbackFile).toString() else null,
            "sizeBytes" to if (fileOk) fallbackFile!!.length().toDouble() else 0.0,
            "durationMs" to 0.0,
            "recordingStartMs" to fallbackStartMs.toDouble(),
            "error" to (t.message ?: "stop_recording_failed"),
          )
        )
        return@post
      }

      mainHandler.postDelayed({
        if (!completed.get()) {
          pendingStopCallback = null
          val fileOk = fallbackFile != null && fallbackFile.exists() && fallbackFile.length() > 0L
          completeOnce(
            mapOf(
              "uri" to if (fileOk) Uri.fromFile(fallbackFile).toString() else null,
              "sizeBytes" to if (fileOk) fallbackFile!!.length().toDouble() else 0.0,
              "durationMs" to 0.0,
              "recordingStartMs" to fallbackStartMs.toDouble(),
              "error" to if (fileOk) null else "stop_recording_timeout",
            )
          )
        }
      }, 6000L)
    }
  }

  private fun ensureLandmarkerAsync(uriStr: String) {
    if (isDestroyed || (landmarker != null && loadedModelUri == uriStr)) return
    if (!loadingLandmarker.compareAndSet(false, true)) return

    try {
      executor.execute {
        if (isDestroyed) {
          loadingLandmarker.set(false)
          return@execute
        }
        try {
          val path = Uri.parse(uriStr).path ?: uriStr
          val file = File(path)
          if (!file.exists()) {
            emitError("Pose model file not found.")
            return@execute
          }

          val buf: ByteBuffer = FileInputStream(file).use { fis ->
            fis.channel.map(FileChannel.MapMode.READ_ONLY, 0, fis.channel.size())
          }

          fun build(delegate: Delegate): PoseLandmarker {
            val base = BaseOptions.builder()
              .setModelAssetBuffer(buf)
              .setDelegate(delegate)
              .build()
            val opts = PoseLandmarker.PoseLandmarkerOptions.builder()
              .setBaseOptions(base)
              .setRunningMode(RunningMode.LIVE_STREAM)
              .setNumPoses(1)
              .setMinPoseDetectionConfidence(0.45f)
              .setMinPosePresenceConfidence(0.45f)
              .setMinTrackingConfidence(0.45f)
              .setResultListener { result, input ->
                emitResult(result, input.width, input.height)
              }
              .setErrorListener { error ->
                emitError(error.message ?: "MediaPipe live inference error.")
              }
              .build()
            return PoseLandmarker.createFromOptions(context.applicationContext, opts)
          }

          val created = try {
            build(Delegate.GPU)
          } catch (_: Throwable) {
            buf.rewind()
            build(Delegate.CPU)
          }
          if (isDestroyed) {
            try {
              created.close()
            } catch (_: Throwable) {
            }
            return@execute
          }
          try {
            landmarker?.close()
          } catch (_: Throwable) {
          }
          landmarker = created
          loadedModelUri = uriStr
        } catch (t: Throwable) {
          emitError(t.message ?: "Failed to load MediaPipe pose model.")
        } finally {
          loadingLandmarker.set(false)
        }
      }
    } catch (_: Throwable) {
      loadingLandmarker.set(false)
    }
  }

  private fun processFrame(imageProxy: ImageProxy) {
    try {
      if (isDestroyed) return
      val lm = landmarker ?: return
      val bmp = Bitmap.createBitmap(imageProxy.width, imageProxy.height, Bitmap.Config.ARGB_8888)
      bmp.copyPixelsFromBuffer(imageProxy.planes[0].buffer)

      val rot = imageProxy.imageInfo.rotationDegrees
      val upright = if (rot != 0) {
        val m = Matrix().apply { postRotate(rot.toFloat()) }
        val r = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, m, true)
        bmp.recycle()
        r
      } else {
        bmp
      }

      if (isDestroyed) {
        upright.recycle()
        return
      }

      // Do NOT recycle `upright` after detectAsync(): MediaPipe LIVE_STREAM reads the Bitmap
      // asynchronously on its internal inference thread; recycling immediately causes SIGSEGV.
      val mpImage = BitmapImageBuilder(upright).build()
      val tsMs = max(lastDetectTsMs + 1L, SystemClock.elapsedRealtime())
      lastDetectTsMs = tsMs
      lm.detectAsync(mpImage, tsMs)
    } catch (_: Throwable) {
    } finally {
      imageProxy.close()
    }
  }

  private fun emitResult(result: PoseLandmarkerResult, width: Int, height: Int) {
    if (isDestroyed || !isAttachedToWindow) return
    val pose = result.landmarks().firstOrNull()
    val payload: Map<String, Any> = if (pose == null) {
      val now = SystemClock.elapsedRealtime()
      if (now - lastEmptyEmitMs < 250L) return
      lastEmptyEmitMs = now
      mapOf(
        "timestampMs" to result.timestampMs().toDouble(),
        "width" to width,
        "height" to height,
        "landmarks" to emptyList<Map<String, Double>>(),
      )
    } else {
      val mirrorX = facingFront
      val landmarks = pose.map { lm ->
        val xVal = if (mirrorX) (1.0 - lm.x().toDouble()) else lm.x().toDouble()
        mapOf(
          "x" to xVal,
          "y" to lm.y().toDouble(),
          "z" to lm.z().toDouble(),
          "visibility" to lm.visibility().orElse(1f).toDouble(),
          "presence" to lm.presence().orElse(1f).toDouble(),
        )
      }
      mapOf(
        "timestampMs" to result.timestampMs().toDouble(),
        "width" to width,
        "height" to height,
        "landmarks" to landmarks,
      )
    }

    mainHandler.post {
      if (isDestroyed || !isAttachedToWindow) return@post
      try {
        onLiveFrame(payload)
      } catch (_: Throwable) {
      }
    }
  }

  private fun emitError(message: String) {
    mainHandler.post {
      if (isDestroyed || !isAttachedToWindow) return@post
      try {
        onLiveError(mapOf("message" to message))
      } catch (_: Throwable) {
      }
    }
  }

  private fun stopCamera() {
    try {
      activeRecording?.stop()
    } catch (_: Throwable) {
    }
    try {
      cameraProvider?.unbindAll()
    } catch (_: Throwable) {
    }
    videoCapture = null
  }

  override fun onDetachedFromWindow() {
    isDestroyed = true
    stopCamera()
    if (currentInstance?.get() === this) {
      currentInstance = null
    }
    // Close MediaPipe PoseLandmarker on the same single-thread executor that calls detectAsync()
    // so native JNI close() can never race with an in-flight inference call.
    try {
      executor.execute {
        try {
          landmarker?.close()
        } catch (_: Throwable) {
        } finally {
          landmarker = null
          loadedModelUri = null
        }
      }
      executor.shutdown()
    } catch (_: Throwable) {
      landmarker = null
      loadedModelUri = null
    }
    super.onDetachedFromWindow()
  }
}

package expo.modules.vbtvision

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Matrix
import android.net.Uri
import android.os.SystemClock
import android.view.ViewGroup
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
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
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Native CameraX + MediaPipe PoseLandmarker LIVE_STREAM view for causal real-time VBT.
 * Uses TextureView (COMPATIBLE mode) + explicit React Native layout passes so CameraX
 * composites cleanly under Skia overlays without rendering a 0x0 black surface.
 */
class VbtLiveCameraView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onLiveFrame by EventDispatcher()
  private val onLiveError by EventDispatcher()

  private val previewView = PreviewView(context).apply {
    layoutParams = LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    // COMPATIBLE (TextureView) is required inside React Native views with overflow:hidden and Skia overlays.
    implementationMode = PreviewView.ImplementationMode.COMPATIBLE
    scaleType = PreviewView.ScaleType.FILL_CENTER
  }

  private val executor = Executors.newSingleThreadExecutor()
  private var cameraProvider: ProcessCameraProvider? = null
  @Volatile private var landmarker: PoseLandmarker? = null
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
    if (active) {
      startCameraIfReady()
    }
  }

  private fun startCameraIfReady() {
    if (!active || !isAttachedToWindow) return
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
      if (!active || !isAttachedToWindow) return@addListener
      try {
        val provider = providerFuture.get()
        cameraProvider = provider
        provider.unbindAll()

        val preview = Preview.Builder().build().also {
          it.surfaceProvider = previewView.surfaceProvider
        }

        val analysis = ImageAnalysis.Builder()
          .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
          .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
          .build()

        analysis.setAnalyzer(executor) { imageProxy ->
          processFrame(imageProxy)
        }

        val selector = if (facingFront) {
          CameraSelector.DEFAULT_FRONT_CAMERA
        } else {
          CameraSelector.DEFAULT_BACK_CAMERA
        }

        provider.bindToLifecycle(lifecycleOwner, selector, preview, analysis)
        scheduleRelayout()
      } catch (t: Throwable) {
        emitError(t.message ?: "Failed to start CameraX preview.")
      }
    }, ContextCompat.getMainExecutor(context))
  }

  private fun ensureLandmarkerAsync(uriStr: String) {
    if (landmarker != null && loadedModelUri == uriStr) return
    if (!loadingLandmarker.compareAndSet(false, true)) return

    executor.execute {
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
          return PoseLandmarker.createFromOptions(context, opts)
        }

        val created = try {
          build(Delegate.GPU)
        } catch (_: Throwable) {
          buf.rewind()
          build(Delegate.CPU)
        }
        landmarker?.close()
        landmarker = created
        loadedModelUri = uriStr
      } catch (t: Throwable) {
        emitError(t.message ?: "Failed to load MediaPipe pose model.")
      } finally {
        loadingLandmarker.set(false)
      }
    }
  }

  private fun processFrame(imageProxy: ImageProxy) {
    try {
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

      val mpImage = BitmapImageBuilder(upright).build()
      val tsMs = SystemClock.elapsedRealtime()
      lm.detectAsync(mpImage, tsMs)
      upright.recycle()
    } catch (_: Throwable) {
    } finally {
      imageProxy.close()
    }
  }

  private fun emitResult(result: PoseLandmarkerResult, width: Int, height: Int) {
    val pose = result.landmarks().firstOrNull()
    if (pose == null) {
      val now = SystemClock.elapsedRealtime()
      if (now - lastEmptyEmitMs < 250L) return
      lastEmptyEmitMs = now
      onLiveFrame(
        mapOf(
          "timestampMs" to result.timestampMs().toDouble(),
          "width" to width,
          "height" to height,
          "landmarks" to emptyList<Map<String, Double>>(),
        )
      )
      return
    }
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
    onLiveFrame(
      mapOf(
        "timestampMs" to result.timestampMs().toDouble(),
        "width" to width,
        "height" to height,
        "landmarks" to landmarks,
      )
    )
  }

  private fun emitError(message: String) {
    post {
      onLiveError(mapOf("message" to message))
    }
  }

  private fun stopCamera() {
    try {
      cameraProvider?.unbindAll()
    } catch (_: Throwable) {
    }
  }

  override fun onDetachedFromWindow() {
    stopCamera()
    try {
      landmarker?.close()
      landmarker = null
      loadedModelUri = null
    } catch (_: Throwable) {
    }
    super.onDetachedFromWindow()
  }
}
